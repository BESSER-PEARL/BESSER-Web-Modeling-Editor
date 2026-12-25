/**
 * Redux slice for the Agent Simulation feature.
 *
 * State shape:
 *   status: 'idle' | 'starting' | 'running' | 'stopping' | 'error'
 *     — session LIFECYCLE only. Runtime errors reported by the running agent
 *       are routed to the terminal via `reportRuntimeError` and never change it.
 *   sessionId: string | null
 *   startPayload — the NON-SECRET start request, reused by Restart. LLM API keys
 *     live in `agentSimulationCredentialStore`, never in Redux.
 *   currentState / lastTransition — live agent state reported over the WebSocket
 *   stdoutLines, eventList, limits, error (lifecycle error), agentCode, validationErrors
 */
import { createAsyncThunk, createSlice, type GetThunkAPI, PayloadAction } from '@reduxjs/toolkit';
import i18n from '@/main/shared/i18n';
import { ApiError } from '@/main/shared/api/api-client';
import {
  agentSimulationApi,
  getAgentSimulationErrorMessage,
  type AgentSimulationLimits,
  type AgentSimulationRequest,
  type StartAgentSimulationSessionResponse,
  type ValidateAgentResponse,
} from '@/main/shared/api/agentSimulation';
import { agentSimulationCredentialStore } from './credentialStore';
import { track, trackFailure } from '../../shared/services/analytics/events';
import { reportError } from '../../shared/services/errors/reportError';

export type { AgentSimulationLimits } from '@/main/shared/api/agentSimulation';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type AgentSimulationStatus = 'idle' | 'starting' | 'running' | 'stopping' | 'error';

/**
 * Non-secret start payload. Credentials are passed through
 * `agentSimulationCredentialStore` so they never enter Redux actions or state.
 */
export type StartAgentSimulationPayload = AgentSimulationRequest;

export interface AgentSimulationState {
  status: AgentSimulationStatus;
  sessionId: string | null;
  startPayload: StartAgentSimulationPayload | null;
  currentState: string | null;
  lastTransition: string | null;
  stdoutLines: string[];
  eventList: string[];
  limits: AgentSimulationLimits | null;
  error: string | null;
  agentCode: string | null;
  validationErrors: string[];
  /** requestId of the start/restart whose result is still wanted; Stop clears it. */
  pendingStartId: string | null;
  /** The session has no chat (`setError`): even if the server still runs it, nobody can go on with it. */
  sessionUnusable: boolean;
}

/**
 * Minimal root-state shape the thunks and selectors need. Declared locally
 * (instead of importing `RootState` from the store) to avoid a circular
 * type dependency between the store and this slice.
 */
export interface AgentSimulationRootState {
  agentSimulation: AgentSimulationState;
}

interface ThunkConfig {
  state: AgentSimulationRootState;
  rejectValue: string;
}

// ---------------------------------------------------------------------------
// Initial state
// ---------------------------------------------------------------------------

export const initialAgentSimulationState: AgentSimulationState = {
  status: 'idle',
  sessionId: null,
  startPayload: null,
  currentState: null,
  lastTransition: null,
  stdoutLines: [],
  eventList: [],
  limits: null,
  error: null,
  agentCode: null,
  validationErrors: [],
  pendingStartId: null,
  sessionUnusable: false,
};

// ---------------------------------------------------------------------------
// Thunks
// ---------------------------------------------------------------------------

function toErrorMessage(error: unknown, fallbackKey: string): string {
  return getAgentSimulationErrorMessage(error, i18n.t(fallbackKey), i18n.t('agentSimulation.errors.timeout'));
}

/**
 * Start and stop requests the server has not answered yet. A server may allow one session per
 * user: it refuses a start that arrives before the previous session is gone.
 */
const openRequests = new Set<Promise<unknown>>();

function untilAnswered<T>(request: Promise<T>): Promise<T> {
  openRequests.add(request);
  const answered = () => openRequests.delete(request);
  request.then(answered, answered);
  return request;
}

/** Close a session on the server. One the server does not know (any more) counts as closed. */
function closeSession(sessionId: string): Promise<void> {
  return untilAnswered(
    agentSimulationApi.stopSession(sessionId).then(
      () => undefined,
      (err) => {
        if (!(err instanceof ApiError && err.status === 404)) throw err;
      },
    ),
  );
}

async function startSession(
  payload: StartAgentSimulationPayload,
  isStillWanted: () => boolean,
): Promise<StartAgentSimulationSessionResponse> {
  const response = await agentSimulationApi.startSession({
    ...payload,
    credentials: agentSimulationCredentialStore.get(),
  });
  // Stopped (or superseded) while starting: nobody wants this session, and the
  // reducers ignore it, so close it on the server instead of orphaning it.
  if (!isStillWanted()) {
    closeSession(response.sessionId).catch(() => {});
  }
  return response;
}

/** When the running session started (`Date.now()`), for the stop event's duration. */
let sessionStartedAt: number | null = null;

/** Content-free facts about the keys a session runs on: which kinds, never their values. */
function trackSessionStarted(): void {
  const credentials = agentSimulationCredentialStore.get();
  sessionStartedAt = Date.now();
  track('agent_simulation_started', {
    key_mode: credentials ? 'own' : 'quota',
    has_openai_key: Boolean(credentials?.openAiApiKey),
    has_hf_token: Boolean(credentials?.huggingFaceToken),
    has_replicate_key: Boolean(credentials?.replicateApiKey),
  });
}

/** Where a simulation was stopped from. */
export type AgentSimulationStopSource = 'stop_button' | 'left_page' | 'project_switch' | 'other';

type SessionThunkApi = GetThunkAPI<ThunkConfig>;

/** Close the running session, if there is one, and start a new one once the server has room for it. */
async function replaceSession(
  payload: StartAgentSimulationPayload,
  reason: 'start' | 'restart',
  { dispatch, getState, requestId, rejectWithValue }: SessionThunkApi,
) {
  const failedKey = `agentSimulation.errors.${reason}Failed`;
  // False once the user stopped, left the page or started another one: the reducers then ignore the outcome.
  const isStillWanted = () => getState().agentSimulation.pendingStartId === requestId;

  const { sessionId: oldSessionId } = getState().agentSimulation;
  if (oldSessionId) {
    try {
      await closeSession(oldSessionId);
    } catch (err) {
      // It may still run, and may be the only one allowed, so leave it as it is.
      trackFailure('agent_simulation_start_failed', err, { reason: `${reason}_stop` });
      const signInIsOver = err instanceof ApiError && err.status === 401;
      return rejectWithValue(
        i18n.t(signInIsOver ? 'agentSimulation.chat.authRequired' : 'agentSimulation.errors.oldSessionNotStopped'),
      );
    }
  }
  while (openRequests.size > 0) await Promise.allSettled(openRequests);
  if (!isStillWanted()) return rejectWithValue(i18n.t(failedKey));

  dispatch(oldSessionClosed());
  try {
    const response = await untilAnswered(startSession(payload, isStillWanted));
    trackSessionStarted();
    return response;
  } catch (err) {
    trackFailure('agent_simulation_start_failed', err, { reason });
    return rejectWithValue(toErrorMessage(err, failedKey));
  }
}

/**
 * Start a session. Set the credentials with `agentSimulationCredentialStore.set()`
 * before dispatching; the thunk argument itself must stay non-secret.
 */
export const startAgentSimulationThunk = createAsyncThunk<
  StartAgentSimulationSessionResponse,
  StartAgentSimulationPayload,
  ThunkConfig
>('agentSimulation/start', (payload, thunkApi) => replaceSession(payload, 'start', thunkApi));

export const validateAgentThunk = createAsyncThunk<ValidateAgentResponse, StartAgentSimulationPayload, ThunkConfig>(
  'agentSimulation/validate',
  async (payload, { rejectWithValue }) => {
    try {
      return await agentSimulationApi.validate(payload);
    } catch (err) {
      return rejectWithValue(toErrorMessage(err, 'agentSimulation.errors.validateFailed'));
    }
  },
);

export const stopAgentSimulationThunk = createAsyncThunk<void, AgentSimulationStopSource | void, ThunkConfig>(
  'agentSimulation/stop',
  async (source, { getState, rejectWithValue }) => {
    agentSimulationCredentialStore.clear();
    const { sessionId } = getState().agentSimulation;
    if (!sessionId) return;
    track('agent_simulation_stopped', {
      source: source || 'other',
      duration_s: sessionStartedAt === null ? undefined : Math.round((Date.now() - sessionStartedAt) / 1000),
    });
    sessionStartedAt = null;

    try {
      await closeSession(sessionId);
    } catch (err) {
      const message = i18n.t('agentSimulation.errors.stopFailed');
      // A toast, because the simulator page closes either way. Only somebody who pressed the button waits for an answer.
      if (source === 'stop_button') reportError(message, { error: err });
      return rejectWithValue(message);
    }
  },
);

export const restartAgentSimulationThunk = createAsyncThunk<StartAgentSimulationSessionResponse, void, ThunkConfig>(
  'agentSimulation/restart',
  async (_, thunkApi) => {
    const { startPayload } = thunkApi.getState().agentSimulation;
    if (!startPayload) return thunkApi.rejectWithValue(i18n.t('agentSimulation.errors.restartUnavailable'));
    return replaceSession(startPayload, 'restart', thunkApi);
  },
);

export const fetchLimitsThunk = createAsyncThunk<AgentSimulationLimits, void, ThunkConfig>(
  'agentSimulation/fetchLimits',
  async (_, { rejectWithValue }) => {
    try {
      return await agentSimulationApi.getLimits();
    } catch (err) {
      return rejectWithValue(toErrorMessage(err, 'agentSimulation.errors.limitsFailed'));
    }
  },
);

// ---------------------------------------------------------------------------
// Slice
// ---------------------------------------------------------------------------

const MAX_STDOUT_LINES = 2000;

function pushStdoutLine(state: AgentSimulationState, line: string) {
  state.stdoutLines.push(line);
  if (state.stdoutLines.length > MAX_STDOUT_LINES) {
    state.stdoutLines = state.stdoutLines.slice(-MAX_STDOUT_LINES);
  }
}

function endSession(state: AgentSimulationState) {
  // Started again while the server was still closing the old session.
  if (state.pendingStartId) return;
  state.status = 'idle';
  state.sessionId = null;
  state.startPayload = null;
}

/** A session is left only when it could not be stopped: if it has a chat it goes on, and the error is just a message. */
function statusAfterFailedStart(state: AgentSimulationState): AgentSimulationStatus {
  return state.sessionId && !state.sessionUnusable ? 'running' : 'error';
}

const agentSimulationSlice = createSlice({
  name: 'agentSimulation',
  initialState: initialAgentSimulationState,
  reducers: {
    /** Lifecycle error: the session is unusable (e.g. WebSocket auth rejected). */
    setError(state, action: PayloadAction<string | null>) {
      if (action.payload && state.pendingStartId) {
        // The session about to start has no chat yet, so this is about the old one. It only matters if that one stays.
        state.sessionUnusable = state.sessionId !== null;
        return;
      }
      state.error = action.payload;
      if (action.payload) {
        state.status = 'error';
        state.sessionUnusable = true;
      }
    },
    /** Runtime error reported by the running agent — shown in the terminal, lifecycle untouched. */
    reportRuntimeError(state, action: PayloadAction<string>) {
      pushStdoutLine(state, `[error] ${action.payload}`);
    },
    appendStdoutLine(state, action: PayloadAction<string>) {
      pushStdoutLine(state, action.payload);
    },
    setCurrentAgentState(state, action: PayloadAction<string>) {
      state.currentState = action.payload;
    },
    setLastTransition(state, action: PayloadAction<string>) {
      state.lastTransition = action.payload;
    },
    setEventList(state, action: PayloadAction<string[]>) {
      state.eventList = action.payload;
    },
    /** No old session is left on the server, and the new one is not there yet. */
    oldSessionClosed(state) {
      state.sessionId = null;
      state.sessionUnusable = false;
      state.stdoutLines = [];
      state.currentState = null;
      state.lastTransition = null;
    },
  },
  extraReducers: (builder) => {
    // startAgentSimulationThunk — as in a restart, a session that still runs and its output
    // stay until the server has closed it (`oldSessionClosed`), so that the user can go on
    // with it when that fails.
    builder
      .addCase(startAgentSimulationThunk.pending, (state, action) => {
        state.status = 'starting';
        state.error = null;
        state.startPayload = action.meta.arg;
        state.pendingStartId = action.meta.requestId;
      })
      .addCase(startAgentSimulationThunk.fulfilled, (state, action) => {
        if (state.pendingStartId !== action.meta.requestId) return;
        state.pendingStartId = null;
        state.status = 'running';
        state.sessionId = action.payload.sessionId;
        state.eventList = action.payload.eventList ?? [];
      })
      .addCase(startAgentSimulationThunk.rejected, (state, action) => {
        if (state.pendingStartId !== action.meta.requestId) return;
        state.pendingStartId = null;
        state.status = statusAfterFailedStart(state);
        state.error = action.payload ?? i18n.t('agentSimulation.errors.startFailed');
      });

    // stopAgentSimulationThunk
    builder
      .addCase(stopAgentSimulationThunk.pending, (state, action) => {
        // Only the simulator page waits for the server. Elsewhere the user can start another
        // simulation meanwhile, and WorkspaceShell opens the page when 'idle' ends.
        state.status = action.meta.arg === 'stop_button' ? 'stopping' : 'idle';
        state.pendingStartId = null;
      })
      .addCase(stopAgentSimulationThunk.fulfilled, endSession)
      .addCase(stopAgentSimulationThunk.rejected, endSession);

    // restartAgentSimulationThunk — tears down the current session and starts fresh
    // without transitioning through 'idle' (which would navigate away from the test page).
    builder
      .addCase(restartAgentSimulationThunk.pending, (state, action) => {
        state.status = 'starting';
        state.error = null;
        state.validationErrors = [];
        state.pendingStartId = action.meta.requestId;
      })
      .addCase(restartAgentSimulationThunk.fulfilled, (state, action) => {
        if (state.pendingStartId !== action.meta.requestId) return;
        state.pendingStartId = null;
        state.status = 'running';
        state.sessionId = action.payload.sessionId;
        state.eventList = action.payload.eventList ?? [];
      })
      .addCase(restartAgentSimulationThunk.rejected, (state, action) => {
        if (state.pendingStartId !== action.meta.requestId) return;
        state.pendingStartId = null;
        state.status = statusAfterFailedStart(state);
        state.error = action.payload ?? i18n.t('agentSimulation.errors.restartFailed');
      });

    // fetchLimitsThunk
    builder.addCase(fetchLimitsThunk.fulfilled, (state, action) => {
      state.limits = action.payload;
    });

    // validateAgentThunk — intentionally does NOT change `status`.
    // Validation is a pre-flight check; the status should stay 'idle' until
    // startAgentSimulationThunk actually creates a session.  Changing status here
    // caused isTestAgentActive to flip true prematurely, which (a) navigated
    // the user to /agent-simulation before they filled in credentials and (b) left
    // status stuck in a non-idle value whenever the user cancelled the dialog
    // or navigated away, breaking all subsequent Test Agent clicks.
    builder
      .addCase(validateAgentThunk.pending, (state) => {
        state.agentCode = null;
        state.validationErrors = [];
      })
      .addCase(validateAgentThunk.fulfilled, (state, action) => {
        state.agentCode = action.payload.agentCode;
        if (!action.payload.valid) {
          state.validationErrors = action.payload.errors;
        } else {
          state.eventList = action.payload.eventList;
        }
      })
      .addCase(validateAgentThunk.rejected, (state, action) => {
        state.validationErrors = [action.payload ?? i18n.t('agentSimulation.errors.validateFailed')];
      });
  },
});

const { oldSessionClosed } = agentSimulationSlice.actions;

export const {
  setError,
  reportRuntimeError,
  appendStdoutLine,
  setCurrentAgentState,
  setLastTransition,
  setEventList,
} = agentSimulationSlice.actions;

export const agentSimulationReducer = agentSimulationSlice.reducer;

// ---------------------------------------------------------------------------
// Selectors
// ---------------------------------------------------------------------------

const selectAgentSimulation = (state: AgentSimulationRootState) => state.agentSimulation;

export const selectAgentSimulationStatus = (state: AgentSimulationRootState) => selectAgentSimulation(state).status;
export const selectSessionId = (state: AgentSimulationRootState) => selectAgentSimulation(state).sessionId;
export const selectCurrentAgentState = (state: AgentSimulationRootState) => selectAgentSimulation(state).currentState;
export const selectLastTransition = (state: AgentSimulationRootState) => selectAgentSimulation(state).lastTransition;
export const selectStdoutLines = (state: AgentSimulationRootState) => selectAgentSimulation(state).stdoutLines;
export const selectEventList = (state: AgentSimulationRootState) => selectAgentSimulation(state).eventList;
export const selectAgentSimulationLimits = (state: AgentSimulationRootState) => selectAgentSimulation(state).limits;
export const selectAgentSimulationError = (state: AgentSimulationRootState) => selectAgentSimulation(state).error;
export const selectIsSimulationRunning = (state: AgentSimulationRootState) => {
  const status = selectAgentSimulationStatus(state);
  return status !== 'idle';
};
export const selectAgentCode = (state: AgentSimulationRootState) => selectAgentSimulation(state).agentCode;
export const selectValidationErrors = (state: AgentSimulationRootState) => selectAgentSimulation(state).validationErrors;
export const selectStartPayload = (state: AgentSimulationRootState) => selectAgentSimulation(state).startPayload;

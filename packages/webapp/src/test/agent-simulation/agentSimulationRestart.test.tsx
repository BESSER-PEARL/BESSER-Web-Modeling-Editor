import React from 'react';
import { act, render } from '@testing-library/react';
import { configureStore } from '@reduxjs/toolkit';
import { Provider } from 'react-redux';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { resetGitHubAuthForTests } from '@/main/shared/services/github/githubAuth';
import {
  agentSimulationReducer,
  appendStdoutLine,
  restartAgentSimulationThunk,
  setError,
  startAgentSimulationThunk,
  stopAgentSimulationThunk,
} from '@/main/features/agent-simulation/agentSimulationSlice';
import { AgentSimulationPage } from '@/main/features/agent-simulation/AgentSimulationPage';
import { agentSimulationCredentialStore } from '@/main/features/agent-simulation/credentialStore';

vi.mock('@/main/features/agent-simulation/AgentSimulationPanel', () => ({ AgentSimulationPanel: () => null }));
vi.mock('@/main/app/store/workspaceSlice', () => ({ selectActiveDiagram: () => null }));

const payload = { title: 'AgentReviewer', model: {} };
const credentials = { openAiApiKey: 'sk-secret' };

/**
 * A server that allows one session per user, as BESSER's `agent_simulator_router.py`: it takes the place when a
 * start arrives and frees it when a stop arrives. A stop takes longer to arrive than a start sent with it.
 */
class OneSessionServer {
  sessions = new Set<string>();
  startedWith: unknown[] = [];
  /** Answer stops with this error instead. */
  failStopsWith: number | null = null;
  private count = 0;
  private held: Partial<Record<'POST' | 'DELETE', Promise<void>>> = {};

  /** Keep requests of this kind unanswered until the returned function is called. */
  hold(method: 'POST' | 'DELETE'): () => void {
    let release!: () => void;
    this.held[method] = new Promise((resolve) => (release = resolve));
    return () => {
      delete this.held[method];
      release();
    };
  }

  fetch = async (url: string, init: RequestInit) => {
    const answer = (status: number, body: unknown) => ({
      ok: status < 300,
      status,
      statusText: '',
      json: async () => body,
    });
    if (init.method === 'POST') {
      if (this.sessions.size > 0)
        return answer(429, { detail: 'You already have 1 active agent simulation session(s).' });
      const sessionId = `session-${++this.count}`;
      this.sessions.add(sessionId);
      this.startedWith.push(JSON.parse(init.body as string).credentials);
      await this.held.POST;
      return answer(200, { sessionId, eventList: [] });
    }
    await new Promise((resolve) => setTimeout(resolve, 5));
    await this.held.DELETE;
    if (this.failStopsWith) return answer(this.failStopsWith, { detail: 'boom' });
    return this.sessions.delete(url.split('/').pop()!)
      ? answer(200, { ok: true })
      : answer(404, { detail: 'Not found' });
  };
}

let server: OneSessionServer;
const makeStore = () => configureStore({ reducer: { agentSimulation: agentSimulationReducer } });
type Store = ReturnType<typeof makeStore>;
const state = (store: Store) => store.getState().agentSimulation;

async function runningStore(): Promise<Store> {
  const store = makeStore();
  agentSimulationCredentialStore.set(credentials);
  await store.dispatch(startAgentSimulationThunk(payload));
  expect(state(store).status).toBe('running');
  return store;
}

const openPage = (store: Store) =>
  render(
    <Provider store={store}>
      <MemoryRouter>
        <AgentSimulationPage />
      </MemoryRouter>
    </Provider>,
  );

beforeEach(() => {
  resetGitHubAuthForTests();
  agentSimulationCredentialStore.clear();
  server = new OneSessionServer();
  vi.stubGlobal('fetch', server.fetch);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('Restart on a server that allows one session per user', () => {
  it('starts a new session each time, with the same keys', async () => {
    const store = await runningStore();
    for (let i = 2; i <= 6; i += 1) {
      store.dispatch(appendStdoutLine('output of the old session'));
      await store.dispatch(restartAgentSimulationThunk());
      expect(state(store)).toMatchObject({
        status: 'running',
        error: null,
        sessionId: `session-${i}`,
        stdoutLines: [],
      });
      expect([...server.sessions]).toEqual([`session-${i}`]);
    }
    expect(server.startedWith).toEqual(Array(6).fill(credentials));
  });

  it('starts a new session when the server has already ended the old one', async () => {
    const store = await runningStore();
    server.sessions.clear();
    await store.dispatch(restartAgentSimulationThunk());
    expect(state(store)).toMatchObject({ status: 'running', sessionId: 'session-2' });
  });

  it.each([
    ['the server fails', 500, /could not be stopped, so no new one was started\. Press Restart to try again\.$/],
    ['the sign-in is over', 401, /^GitHub authentication required.* sign in first\.$/],
  ])('says what to do when %s, keeps the old session, and works when pressed again', async (_, status, message) => {
    const store = await runningStore();
    store.dispatch(appendStdoutLine('output of the old session'));
    server.failStopsWith = status;
    await store.dispatch(restartAgentSimulationThunk());
    expect(state(store)).toMatchObject({
      status: 'running',
      error: expect.stringMatching(message),
      sessionId: 'session-1',
      stdoutLines: ['output of the old session'],
    });

    server.failStopsWith = null;
    await store.dispatch(restartAgentSimulationThunk());
    expect(state(store)).toMatchObject({ status: 'running', error: null, sessionId: 'session-2' });
    expect([...server.sessions]).toEqual(['session-2']);
  });

  it('does not count a session as running again when its chat was refused and it cannot be stopped', async () => {
    const store = await runningStore();
    store.dispatch(setError('The chat connection was refused.'));
    server.failStopsWith = 500;
    await store.dispatch(restartAgentSimulationThunk());
    expect(state(store)).toMatchObject({
      status: 'error',
      error: expect.stringMatching(/could not be stopped/),
      sessionId: 'session-1',
    });

    // The next session has a chat of its own.
    server.failStopsWith = null;
    await store.dispatch(restartAgentSimulationThunk());
    server.failStopsWith = 500;
    await store.dispatch(restartAgentSimulationThunk());
    expect(state(store)).toMatchObject({ status: 'running', sessionId: 'session-2' });
  });

  it('starts another agent while one is running', async () => {
    const store = await runningStore();
    await store.dispatch(startAgentSimulationThunk({ ...payload, title: 'AgentCoder' }));
    expect(state(store)).toMatchObject({
      status: 'running',
      sessionId: 'session-2',
      startPayload: { title: 'AgentCoder' },
    });
    expect([...server.sessions]).toEqual(['session-2']);
  });
});

describe('an error that the old session reports while a restart is under way', () => {
  const refusal = 'The chat connection was refused.';
  const settle = () => new Promise((resolve) => setTimeout(resolve, 20));

  it.each(['before', 'after'])('is not shown when it comes %s the old one is closed', async (when) => {
    const store = await runningStore();
    const answerStop = server.hold('DELETE');
    const answerStart = server.hold('POST');
    onTestFinished(() => [answerStop, answerStart].forEach((answer) => answer()));
    const restarting = store.dispatch(restartAgentSimulationThunk());
    await settle();
    expect(state(store).sessionId).toBe('session-1');

    if (when === 'before') store.dispatch(setError(refusal));
    answerStop();
    await settle();
    if (when === 'after') store.dispatch(setError(refusal));
    expect(state(store)).toMatchObject({ status: 'starting', error: null, sessionId: null });

    answerStart();
    await restarting;
    expect(state(store)).toMatchObject({ status: 'running', error: null, sessionId: 'session-2' });

    // The new session has a chat, so it goes on when it cannot be stopped.
    server.failStopsWith = 500;
    await store.dispatch(restartAgentSimulationThunk());
    expect(state(store)).toMatchObject({ status: 'running', sessionId: 'session-2' });

    store.dispatch(setError('The new session was refused.'));
    expect(state(store)).toMatchObject({ status: 'error', error: 'The new session was refused.' });
  });

  it('does not hide that the new session could not be started', async () => {
    const store = await runningStore();
    const answer = server.hold('DELETE');
    const restarting = store.dispatch(restartAgentSimulationThunk());
    await settle();
    store.dispatch(setError(refusal));
    server.sessions.add('session-of-another-tab');
    answer();
    await restarting;
    expect(state(store)).toMatchObject({
      status: 'error',
      error: 'You already have 1 active agent simulation session(s).',
      sessionId: null,
    });
  });

  it('still counts when the old session cannot be stopped', async () => {
    const store = await runningStore();
    const answer = server.hold('DELETE');
    server.failStopsWith = 500;
    const restarting = store.dispatch(restartAgentSimulationThunk());
    await settle();
    store.dispatch(setError(refusal));
    answer();
    await restarting;
    expect(state(store)).toMatchObject({
      status: 'error',
      error: expect.stringMatching(/could not be stopped/),
      sessionId: 'session-1',
    });
  });
});

describe('giving up a start or a restart', () => {
  const begin = {
    start: (store: Store) => store.dispatch(startAgentSimulationThunk(payload)),
    restart: (store: Store) => store.dispatch(restartAgentSimulationThunk()),
  };
  const giveUp = {
    'pressing Stop': (store: Store) => store.dispatch(stopAgentSimulationThunk('stop_button')),
    'leaving the page': async (_store: Store, page: ReturnType<typeof openPage>) => page.unmount(),
  };

  it.each([
    ['start', 'POST', 'pressing Stop'],
    ['start', 'POST', 'leaving the page'],
    ['restart', 'DELETE', 'pressing Stop'],
    ['restart', 'DELETE', 'leaving the page'],
    ['restart', 'POST', 'pressing Stop'],
    ['restart', 'POST', 'leaving the page'],
  ] as const)(
    'during a %s, before the server answers the %s, by %s leaves no session behind',
    async (what, method, how) => {
      const store = what === 'restart' ? await runningStore() : makeStore();
      agentSimulationCredentialStore.set(credentials);
      const answer = server.hold(method);
      const begun = begin[what](store);
      const page = openPage(store);
      await act(() => new Promise<void>((resolve) => setTimeout(resolve, 20)));
      expect(state(store).status).toBe('starting');
      expect(server.sessions.size).toBe(1);

      await act(async () => {
        const givenUp = giveUp[how](store, page);
        answer();
        await Promise.all([givenUp, begun]);
      });

      await vi.waitFor(() => expect([...server.sessions]).toEqual([]));
      expect(state(store)).toMatchObject({ status: 'idle', sessionId: null, error: null });
      expect(agentSimulationCredentialStore.get()).toBeUndefined();
      expect(server.startedWith).toEqual(server.startedWith.map(() => credentials));
    },
  );

  it.each(['DELETE', 'POST'] as const)('a new start waits until the server is done with it (%s)', async (method) => {
    const store = await runningStore();
    const answer = server.hold(method);
    const restarting = store.dispatch(restartAgentSimulationThunk());
    await new Promise((resolve) => setTimeout(resolve, 20));
    const stopping = store.dispatch(stopAgentSimulationThunk('left_page'));
    expect(state(store).status).toBe('idle');

    agentSimulationCredentialStore.set(credentials);
    const starting = store.dispatch(startAgentSimulationThunk(payload));
    answer();
    await Promise.all([restarting, stopping, starting]);

    expect(state(store)).toMatchObject({ status: 'running', error: null, startPayload: payload });
    expect([...server.sessions]).toEqual([state(store).sessionId]);
    expect(server.startedWith.at(-1)).toEqual(credentials);
  });
});

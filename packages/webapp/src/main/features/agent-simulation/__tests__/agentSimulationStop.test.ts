import { configureStore } from '@reduxjs/toolkit';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../shared/services/analytics/lazy-analytics', () => ({ captureEvent: vi.fn() }));

const api = vi.hoisted(() => ({ startSession: vi.fn(), stopSession: vi.fn() }));
vi.mock('@/main/shared/api/agentSimulation', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/main/shared/api/agentSimulation')>()),
  agentSimulationApi: api,
}));

import {
  agentSimulationReducer,
  selectIsSimulationRunning,
  startAgentSimulationThunk,
  stopAgentSimulationThunk,
} from '../agentSimulationSlice';

const makeStore = () => configureStore({ reducer: { agentSimulation: agentSimulationReducer } });

/** Every status the store passes through while `action` runs. */
async function statusesDuring(store: ReturnType<typeof makeStore>, action: () => Promise<unknown>) {
  const seen: string[] = [];
  const unsubscribe = store.subscribe(() => seen.push(store.getState().agentSimulation.status));
  await action();
  unsubscribe();
  return seen;
}

describe('stopping the agent simulation', () => {
  beforeEach(() => {
    api.startSession.mockReset();
    api.stopSession.mockReset().mockResolvedValue(undefined);
  });

  // BESSER-PEARL/BESSER#848: the shell stops "any" simulation when the project changes, as opening a lab change
  // does. Passing through 'stopping' read as a simulation starting, and the shell navigated to /agent-simulation.
  it('stays idle when no simulation runs, so the shell never reads it as one starting', async () => {
    const store = makeStore();

    const seen = await statusesDuring(store, () => store.dispatch(stopAgentSimulationThunk('project_switch')));

    expect(seen.length).toBeGreaterThan(0);
    expect(seen.filter((status) => status !== 'idle')).toEqual([]);
    expect(selectIsSimulationRunning(store.getState())).toBe(false);
    expect(api.stopSession).not.toHaveBeenCalled();
  });

  it('goes through stopping to idle when a session runs', async () => {
    api.startSession.mockResolvedValue({ sessionId: 's1', eventList: [] });
    const store = makeStore();
    await store.dispatch(startAgentSimulationThunk({ title: 'Agent', model: {}, config: {} }));

    const seen = await statusesDuring(store, () => store.dispatch(stopAgentSimulationThunk('stop_button')));

    expect(seen).toEqual(['stopping', 'idle']);
    expect(api.stopSession).toHaveBeenCalledWith('s1');
  });
});

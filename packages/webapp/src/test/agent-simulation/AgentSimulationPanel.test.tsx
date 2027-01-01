import React from 'react';
import { configureStore } from '@reduxjs/toolkit';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { Provider } from 'react-redux';
import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import { AgentSimulationPanel } from '@/main/features/agent-simulation/AgentSimulationPanel';
import {
  agentSimulationReducer,
  setError,
  startAgentSimulationThunk,
} from '@/main/features/agent-simulation/agentSimulationSlice';

vi.mock('@/main/features/agent-simulation/BafChatWrapper', () => ({ BafChatWrapper: () => null }));
vi.mock('@/main/features/agent-simulation/TerminalPane', () => ({ TerminalPane: () => null }));
vi.mock('@/main/features/agent-simulation/AgentFileExplorer', () => ({ AgentFileExplorer: () => null }));
vi.mock('@/main/features/agent-simulation/AgentDiagramReadOnly', () => ({ AgentDiagramReadOnly: () => null }));

const reportError = vi.hoisted(() => vi.fn());
vi.mock('@/main/shared/services/errors/reportError', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/main/shared/services/errors/reportError')>()),
  reportError,
}));

const fetchMock = vi.fn();

async function openPanel() {
  const store = configureStore({ reducer: { agentSimulation: agentSimulationReducer } });
  fetchMock.mockResolvedValueOnce({ ok: true, status: 200, json: async () => ({ sessionId: 'sess-1' }) });
  await store.dispatch(startAgentSimulationThunk({ title: 'A', model: {} }));
  render(
    <Provider store={store}>
      <AgentSimulationPanel open diagramTitle="A" />
    </Provider>,
  );
  return store;
}

beforeEach(() => {
  fetchMock.mockReset();
  reportError.mockReset();
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('AgentSimulationPanel', () => {
  it('has Restart in the header, which the chat never covers', async () => {
    await openPanel();
    expect(within(screen.getByRole('banner')).getByRole('button', { name: 'Restart' })).toBeEnabled();
  });

  it('closing the message of a failed stop keeps the simulation', async () => {
    const store = await openPanel();
    fetchMock.mockResolvedValue({ ok: false, status: 500, json: async () => ({ detail: 'boom' }) });
    fireEvent.click(screen.getByRole('button', { name: 'Restart' }));

    expect(await screen.findByText(/could not be stopped/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));

    expect(screen.queryByText(/could not be stopped/)).not.toBeInTheDocument();
    expect(store.getState().agentSimulation).toMatchObject({ status: 'running', sessionId: 'sess-1', error: null });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('closing any other error ends the simulation', async () => {
    const store = await openPanel();
    fetchMock.mockResolvedValue({ ok: true, status: 200, json: async () => ({}) });
    store.dispatch(setError('The connection was refused.'));

    fireEvent.click(await screen.findByRole('button', { name: 'Close' }));
    await vi.waitFor(() => expect(store.getState().agentSimulation).toMatchObject({ status: 'idle', sessionId: null }));
  });

  it('says so when Stop fails, and returns to the editor', async () => {
    const store = await openPanel();
    fetchMock.mockResolvedValue({ ok: false, status: 500, json: async () => ({ detail: 'boom' }) });
    fireEvent.click(screen.getByRole('button', { name: 'Stop simulation' }));

    await vi.waitFor(() => expect(store.getState().agentSimulation).toMatchObject({ status: 'idle', sessionId: null }));
    expect(reportError).toHaveBeenCalledWith(
      'Failed to stop the agent simulation.',
      expect.objectContaining({ error: expect.objectContaining({ status: 500 }) }),
    );
  });
});

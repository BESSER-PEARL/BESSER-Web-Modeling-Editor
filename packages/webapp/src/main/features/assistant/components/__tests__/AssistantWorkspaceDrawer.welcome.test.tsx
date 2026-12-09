/**
 * The drawer's welcome screen: a mono label instead of a second logo, starter
 * ideas with short labels that fill in the full prompt, an example prompt typed
 * into the composer's placeholder, the connection shown only when it is down, and a pill that
 * says where it goes back to.
 */

import React from 'react';
import { configureStore } from '@reduxjs/toolkit';
import { Provider } from 'react-redux';
import { MemoryRouter } from 'react-router-dom';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import en from '../../../../../../../i18n/en/webapp.json';
import { specDrivenReducer } from '../../../spec-driven';
import { workspaceReducer } from '../../../../app/store/workspaceSlice';

const logic = vi.hoisted(() => ({
  inputValue: '',
  connectionStatus: 'connected',
  setInputValue: (() => {}) as (value: string) => void,
}));

vi.mock('../../hooks/useAssistantLogic', () => ({
  useAssistantLogic: () => ({
    messages: [],
    inputValue: logic.inputValue,
    setInputValue: logic.setInputValue,
    isGenerating: false,
    connectionStatus: logic.connectionStatus,
    messageMeta: {},
    progressSteps: [],
    lastSentMessage: '',
    messageListContainerRef: { current: null },
    showScrollToBottom: false,
    scrollMessagesToBottom: () => {},
    handleSubmit: async () => {},
    sendVoiceMessage: async () => {},
    stopGenerating: () => {},
    requestNewChat: () => {},
    reportIssue: async () => {},
    assistantClient: {},
  }),
}));
vi.mock('../AssistantByokDialog', () => ({ AssistantByokDialog: () => null }));
vi.mock('../../../github/components/RepoChatHeader', () => ({ RepoChatHeader: () => null }));

import { AssistantWorkspaceDrawer } from '../AssistantWorkspaceDrawer';

beforeAll(() => {
  if (!('ResizeObserver' in window)) {
    (window as unknown as { ResizeObserver: unknown }).ResizeObserver = class {
      observe() {}
      unobserve() {}
      disconnect() {}
    };
  }
});

afterEach(() => {
  cleanup();
  logic.inputValue = '';
  logic.connectionStatus = 'connected';
  logic.setInputValue = () => {};
});

const renderOpen = () => {
  const store = configureStore({ reducer: { specDriven: specDrivenReducer, workspace: workspaceReducer } });
  return render(
    <MemoryRouter>
      <Provider store={store}>
        <AssistantWorkspaceDrawer open onOpenChange={() => {}} />
      </Provider>
    </MemoryRouter>,
  );
};

const labels = en.assistant.starterLabels as Record<string, string>;
const prompts = en.assistant.starterPrompts as Record<string, string>;

describe('AssistantWorkspaceDrawer welcome screen', () => {
  it('opens with the agentic label, not a second logo or a framework badge', () => {
    const { container } = renderOpen();
    expect(screen.getByText(en.project.landing.agent.kicker)).toBeInTheDocument();
    expect(container.querySelector('img[alt="BESSER"]')).toBeNull();
    expect(container.textContent).not.toContain('Powered by BAF');
  });

  it('shows three starters by short label; a click fills in the full prompt', () => {
    const setInputValue = vi.fn();
    logic.setInputValue = setInputValue;
    renderOpen();

    const starters = Object.keys(labels)
      .map((key) => ({ key, button: screen.queryByRole('button', { name: labels[key] }) }))
      .filter((s) => s.button);
    expect(starters).toHaveLength(3);
    const [{ key, button }] = starters;
    expect(button).toHaveAttribute('title', prompts[key]);
    fireEvent.click(button!);
    expect(setInputValue).toHaveBeenCalledWith(prompts[key]);
  });

  it('types an example prompt into the composer placeholder when it opens', () => {
    vi.useFakeTimers();
    try {
      const { container } = renderOpen();
      const textarea = () => container.querySelector('textarea')!;
      const sample = en.project.landing.agent.samplePrompt;

      expect(textarea()).toHaveAttribute('placeholder', '');
      act(() => {
        vi.advanceTimersByTime(450 + 70 * 3);
      });
      expect(sample.startsWith(textarea().getAttribute('placeholder')!)).toBe(true);
      expect(textarea().getAttribute('placeholder')!.length).toBeGreaterThan(0);
      act(() => {
        vi.advanceTimersByTime(70 * sample.length);
      });
      expect(textarea()).toHaveAttribute('placeholder', sample);
    } finally {
      vi.useRealTimers();
    }
  });

  it('shows the connection only when it is down', () => {
    renderOpen();
    expect(screen.queryByText(en.assistant.connection.connected)).toBeNull();
    cleanup();

    logic.connectionStatus = 'disconnected';
    renderOpen();
    expect(screen.getByRole('status')).toHaveTextContent(en.assistant.connection.disconnected);
  });

  it('labels the open pill with where it goes back to', () => {
    renderOpen();
    expect(screen.getByText(en.assistant.drawer.labelOpen)).toBeInTheDocument();
    expect(en.assistant.drawer.labelOpen).toBe('Back to the model');
  });
});

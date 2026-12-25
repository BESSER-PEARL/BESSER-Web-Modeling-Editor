/**
 * BESSER #841: the open drawer is an opaque sheet over the editor, so the
 * "See GUI" chip must close it as well as switch to the GUI tab. It used to
 * switch the tab behind the drawer and the click looked like it did nothing.
 */

import React from 'react';
import { configureStore } from '@reduxjs/toolkit';
import { Provider } from 'react-redux';
import { MemoryRouter } from 'react-router-dom';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import { specDrivenReducer } from '../../../spec-driven';
import { workspaceReducer } from '../../../../app/store/workspaceSlice';

// The chips exactly as the agent (src/conversation/suggestions.py) sends them.
let chips: Array<Record<string, string>> = [];

vi.mock('../../hooks/useAssistantLogic', () => ({
  useAssistantLogic: () => ({
    messages: [
      { id: 'u1', role: 'user', content: 'build me a GUI' },
      { id: 'a1', role: 'assistant', content: 'Your GUI is ready.' },
    ],
    inputValue: '',
    setInputValue: () => {},
    isGenerating: false,
    connectionStatus: 'connected',
    rateLimitStatus: { requestsLastMinute: 0, requestsLastHour: 0, cooldownRemaining: 0 },
    messageMeta: { a1: { suggestedActions: chips } },
    progressSteps: [],
    lastSentMessage: '',
    messageListContainerRef: { current: null },
    showScrollToBottom: false,
    scrollMessagesToBottom: () => {},
    handleSubmit: async () => {},
    sendVoiceMessage: async () => {},
    stopGenerating: () => {},
    requestNewChat: () => {},
    runCardActions: () => ({}),
    reportIssue: async () => {},
    assistantClient: {},
  }),
}));
vi.mock('../AssistantByokDialog', () => ({ AssistantByokDialog: () => null }));
vi.mock('../StartFromRepoDialog', () => ({ StartFromRepoDialog: () => null }));
vi.mock('../../../github/components/RepoChatHeader', () => ({ RepoChatHeader: () => null }));

import { AssistantWorkspaceDrawer } from '../AssistantWorkspaceDrawer';

beforeAll(() => {
  if (!('ResizeObserver' in window)) {
    (window as any).ResizeObserver = class {
      observe() {}
      unobserve() {}
      disconnect() {}
    };
  }
});

afterEach(() => cleanup());

function mountOpenDrawer() {
  const onOpenChange = vi.fn();
  const onSwitchDiagram = vi.fn(async () => true);
  const store = configureStore({ reducer: { specDriven: specDrivenReducer, workspace: workspaceReducer } });
  render(
    <MemoryRouter>
      <Provider store={store}>
        <AssistantWorkspaceDrawer open onOpenChange={onOpenChange} onSwitchDiagram={onSwitchDiagram} />
      </Provider>
    </MemoryRouter>,
  );
  return { onOpenChange, onSwitchDiagram };
}

describe('AssistantWorkspaceDrawer "See GUI" chip (#841)', () => {
  it('control: "Review the spec" closes the drawer', async () => {
    chips = [{ label: 'Review the spec', prompt: 'wme:review-spec' }];
    const { onOpenChange } = mountOpenDrawer();
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /Review the spec/ }));
    });
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it('switches to the GUI tab and closes the drawer so the GUI is visible', async () => {
    chips = [
      { label: 'Describe my GUI', prompt: 'describe my gui' },
      { label: 'See GUI', prompt: '', action: 'open-gui' },
    ];
    const { onOpenChange, onSwitchDiagram } = mountOpenDrawer();
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /See GUI/ }));
    });
    expect(onSwitchDiagram).toHaveBeenCalledWith('GUINoCodeDiagram');
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });
});

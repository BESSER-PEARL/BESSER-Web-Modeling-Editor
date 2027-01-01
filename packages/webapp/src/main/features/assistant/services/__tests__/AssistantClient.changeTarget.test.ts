/**
 * `changeTarget` ("app" | "model") travels in the context of a user message only
 * while the "changes go to" indicator is shown; the agent's classifier reads it
 * as a fact instead of guessing from the wording.
 */
import { describe, expect, it } from 'vitest';

import { AssistantClient } from '../AssistantClient';

const sendWith = (provider: () => unknown) => {
  const client = new AssistantClient('ws://never-connect.invalid');
  const sent: string[] = [];
  (client as unknown as { ws: unknown }).ws = { readyState: 1, send: (s: string) => sent.push(s) };
  (client as unknown as { isConnected: boolean }).isConnected = true;
  (client as unknown as { contextProvider: unknown }).contextProvider = provider;
  client.sendMessage('could you improve the UI design a bit?', 'GUINoCodeDiagram');
  (client as unknown as { clearResponseTimer(): void }).clearResponseTimer();
  return JSON.parse(JSON.parse(sent[0]).message);
};

describe('AssistantClient: change target', () => {
  it.each(['app', 'model'])('sends %s', (changeTarget) => {
    expect(sendWith(() => ({ changeTarget })).context.changeTarget).toBe(changeTarget);
  });

  it('sends the page and element open in the GUI editor', () => {
    const guiFocus = { pageName: 'Orders', path: [1, 0] };
    expect(sendWith(() => ({ guiFocus })).context.guiFocus).toEqual(guiFocus);
  });

  it('sends nothing when the indicator is not shown', () => {
    expect('changeTarget' in sendWith(() => ({})).context).toBe(false);
  });
});

/**
 * Whitelist regression test for AssistantClient.
 *
 * The `KNOWN_ACTIONS` Set in AssistantClient.ts is a runtime whitelist
 * — any action whose name is not in the set is silently dropped by
 * `isActionPayload()`. When the modeling agent emits a new action name
 * (e.g. `trigger_smart_generator`) the whitelist MUST be updated or
 * the new action never reaches `handleAction`.
 *
 * This test is explicitly pinned to `trigger_smart_generator` so if
 * someone accidentally removes it from KNOWN_ACTIONS, the test fails
 * loudly and they can't ship the regression.
 */

import { describe, expect, it, vi } from 'vitest';
import { AssistantClient } from '../AssistantClient';

describe('AssistantClient whitelist — trigger_smart_generator regression', () => {
  it('can be constructed with a bogus URL (sanity)', () => {
    const client = new AssistantClient('ws://never-connect.invalid');
    expect(client).toBeDefined();
  });

  it('trigger_smart_generator is present in the source whitelist', async () => {
    // Read the AssistantClient source at test-time and verify the
    // action name appears in the KNOWN_ACTIONS set definition. This
    // literal regex check catches a find-and-replace-gone-wrong that
    // would otherwise silently drop the action.
    const fs = await import('node:fs');
    const path = await import('node:path');
    const sourcePath = path.resolve(
      __dirname,
      '..',
      'AssistantClient.ts',
    );
    const source = fs.readFileSync(sourcePath, 'utf-8');
    expect(source).toMatch(
      /KNOWN_ACTIONS\s*=\s*new Set\(\[[\s\S]*?'trigger_smart_generator'[\s\S]*?\]\)/,
    );
  });

  it('trigger_smart_generator is present in the AssistantActionName union', async () => {
    const fs = await import('node:fs');
    const path = await import('node:path');
    const sourcePath = path.resolve(
      __dirname,
      '..',
      'assistant-types.ts',
    );
    const source = fs.readFileSync(sourcePath, 'utf-8');
    expect(source).toMatch(
      /AssistantActionName[\s\S]*?'trigger_smart_generator'/,
    );
  });
});

describe('AssistantClient: what the agent is told of the editor and the message', () => {
  const FILE = [{ filename: 'm.puml', content: 'QQ==', mimeType: 'text/plain' }];
  it.each([
    ['now', true],
    ['once it is connected', false],
  ])('says that files came without words, sent %s', async (_when, connected) => {
    const client = new AssistantClient('ws://never-connect.invalid') as any;
    const sent: string[] = [];
    client.ws = { readyState: 1, send: (text: string) => sent.push(text) };
    client.isConnected = connected;
    client.sendMessage('Convert this file to a diagram', 'ClassDiagram', undefined, FILE, 'workspace', true);
    client.sendMessage('a state machine', 'ClassDiagram', undefined, FILE, 'workspace', false);
    client.sendMessage('hello', 'ClassDiagram', undefined, undefined, 'workspace', false);
    client.isConnected = true;
    client.processMessageQueue();
    await vi.waitFor(() => expect(sent).toHaveLength(3));
    client.clearResponseTimer();
    const payloads = sent.map((text) => JSON.parse(JSON.parse(text).message));
    expect(payloads.map((payload) => payload.onlyFiles)).toEqual([true, undefined, undefined]);
    // useGeneratorExecution.assistantClassGenerators.test.tsx checks that it does
    expect(payloads.map((payload) => payload.context.generatesStoredAgent)).toEqual([true, true, true]);
  });
});

describe('AssistantClient: undo on request', () => {
  it('tells the agent that this editor can undo, and hands its undo to the handler', () => {
    const client = new AssistantClient('ws://never-connect.invalid') as any;
    const sent: string[] = [];
    client.ws = { readyState: 1, send: (text: string) => sent.push(text) };
    client.isConnected = true;
    client.sendMessage('undo that', 'ClassDiagram');
    client.clearResponseTimer();
    expect(JSON.parse(JSON.parse(sent[0]).message).context.supportsUndo).toBe(true);

    const actions: string[] = [];
    client.onAction((payload: { action: string }) => actions.push(payload.action));
    client.handleMessage({ data: JSON.stringify({ action: 'undo_last_change', turnId: client.turnId, replySeq: 1 }) });
    expect(actions).toEqual(['undo_last_change']);
  });
});

/**
 * The editor speaks the protocol version its generated types describe
 * (`generated/agent-protocol.schema.json`), says so on every message, and warns
 * once when the agent announces a different one.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';

import { AssistantClient } from '../AssistantClient';
import { AGENT_PROTOCOL_VERSION } from '../assistant-types';
import schema from '../generated/agent-protocol.schema.json';

const connected = (provider?: () => unknown) => {
  const client = new AssistantClient('ws://never-connect.invalid');
  const sent: string[] = [];
  const internals = client as unknown as {
    ws: unknown;
    isConnected: boolean;
    contextProvider: unknown;
    clearResponseTimer(): void;
    handleMessage(event: { data: string }): void;
  };
  internals.ws = { readyState: 1, send: (s: string) => sent.push(s) };
  internals.isConnected = true;
  if (provider) internals.contextProvider = provider;
  return { client, sent, internals };
};

const reply = (protocolVersion: string) => ({
  data: JSON.stringify({ action: 'assistant_message', message: 'Done.', protocolVersion, replySeq: 1 }),
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('agent protocol version', () => {
  it('is the generated schema version', () => {
    expect(AGENT_PROTOCOL_VERSION).toBe(schema.protocolVersion);
  });

  it('is sent with every user message', () => {
    const { client, sent, internals } = connected();
    client.sendMessage('add a class', 'ClassDiagram');
    internals.clearResponseTimer();
    expect(JSON.parse(JSON.parse(sent[0]).message).protocolVersion).toBe(AGENT_PROTOCOL_VERSION);
  });

  it('warns once when the agent speaks another version, and not when it matches', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { internals } = connected();

    internals.handleMessage(reply(AGENT_PROTOCOL_VERSION));
    expect(warn).not.toHaveBeenCalled();

    internals.handleMessage(reply('3.0'));
    internals.handleMessage(reply('3.0'));
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0][0]).toContain('3.0');
  });
});

describe('diagram summaries', () => {
  it('name each tab by the wire fields the agent reads', () => {
    const projectSnapshot = {
      diagrams: {
        ClassDiagram: [
          {
            id: 'cd1',
            title: 'Library',
            model: { nodes: [{ id: 'c1', type: 'class', data: { name: 'Book' } }], edges: [] },
          },
        ],
        StateMachineDiagram: [{ id: 'sm1', title: 'Order' }],
      },
    };
    const { client, sent, internals } = connected(() => ({ activeDiagramType: 'ClassDiagram', projectSnapshot }));
    client.sendMessage('what do I have?', 'ClassDiagram');
    internals.clearResponseTimer();
    const summaries = JSON.parse(JSON.parse(sent[0]).message).context.diagramSummaries;
    expect(summaries).toEqual([
      expect.objectContaining({
        diagramType: 'ClassDiagram',
        diagramId: 'cd1',
        title: 'Library',
        classNames: ['Book'],
      }),
      expect.objectContaining({ diagramType: 'StateMachineDiagram', diagramId: 'sm1', title: 'Order', empty: true }),
    ]);
    expect(summaries[0]).not.toHaveProperty('type');
  });
});

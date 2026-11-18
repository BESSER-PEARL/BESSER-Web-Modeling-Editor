/**
 * The editor's generated types describe one schema version
 * (`generated/agent-protocol.schema.json`); on the wire it writes "2.0", which
 * every 2.x agent accepts (released 8.1.x agents accept only exactly "2.0"), and
 * warns once when the agent announces another major.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';

import { AssistantClient } from '../AssistantClient';
import { AGENT_PROTOCOL_VERSION, isCompatibleAgentProtocol, WIRE_PROTOCOL_VERSION } from '../assistant-types';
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

  it('is "2.0" on the wire, which released agents require, for every message kind', () => {
    expect(WIRE_PROTOCOL_VERSION).toBe('2.0');
    const { client, sent, internals } = connected();
    client.sendMessage('add a class', 'ClassDiagram');
    internals.clearResponseTimer();
    client.sendFrontendEvent('generator_result', { ok: true, message: 'done' });
    const versions = sent.map((frame) => JSON.parse(JSON.parse(frame).message).protocolVersion);
    expect(versions).toEqual(['2.0', '2.0']);
  });

  it('always sends a frontend_event with a string message, or agents take it for chat text', () => {
    const { client, sent } = connected();
    client.sendFrontendEvent('generator_result', { ok: true });
    const inner = JSON.parse(JSON.parse(sent[0]).message);
    expect(inner).toMatchObject({ action: 'frontend_event', eventType: 'generator_result', message: '' });
  });

  it('treats the same major as compatible', () => {
    expect(isCompatibleAgentProtocol(AGENT_PROTOCOL_VERSION)).toBe(true);
    expect(isCompatibleAgentProtocol('2.0')).toBe(true);
    expect(isCompatibleAgentProtocol('2.1')).toBe(true);
    expect(isCompatibleAgentProtocol('2.7')).toBe(true);
    expect(isCompatibleAgentProtocol('3.0')).toBe(false);
    expect(isCompatibleAgentProtocol('1.0')).toBe(false);
    expect(isCompatibleAgentProtocol('20.0')).toBe(false);
    expect(isCompatibleAgentProtocol('')).toBe(false);
  });

  it('warns once when the agent speaks another major, and not for a 2.x agent', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { internals } = connected();

    internals.handleMessage(reply(AGENT_PROTOCOL_VERSION));
    internals.handleMessage(reply('2.1'));
    internals.handleMessage(reply('2.0'));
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

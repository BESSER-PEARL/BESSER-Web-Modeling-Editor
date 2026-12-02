/** BESSER#745: the conversation is kept on the project, so the specification outlives the chat session. */
import { afterEach, describe, expect, it } from 'vitest';

import {
  MAX_PROJECT_CONVERSATION_CHARS,
  MAX_PROJECT_CONVERSATION_TURNS,
  messagesFromProjectConversation,
  projectConversationTurns,
  sameStoredTurns,
  sameTurns,
  toProjectConversation,
  withExchangeUsage,
} from '../projectConversation';

const msg = (role: string, content: string, extra: Record<string, unknown> = {}) =>
  ({ id: `${role}-${content.slice(0, 8)}`, role, content, ...extra }) as never;

describe('project conversation', () => {
  it('keeps the user and assistant turns, not the status lines', () => {
    const turns = projectConversationTurns([
      msg('user', 'A library system with books, members and loans'),
      msg('assistant', 'Still working on this…', { isProgress: true }),
      msg('assistant', 'Created Book, Member and Loan.'),
      msg('assistant', 'Could not reach the agent', { isError: true }),
    ]);
    expect(turns).toEqual([
      { role: 'user', content: 'A library system with books, members and loans' },
      { role: 'assistant', content: 'Created Book, Member and Loan.' },
    ]);
  });

  it('keeps the newest turns and cuts long ones', () => {
    const many = Array.from({ length: MAX_PROJECT_CONVERSATION_TURNS + 3 }, (_, i) =>
      msg(i % 2 ? 'assistant' : 'user', `turn ${i} ${'x'.repeat(MAX_PROJECT_CONVERSATION_CHARS)}`),
    );
    const turns = projectConversationTurns(many);
    expect(turns).toHaveLength(MAX_PROJECT_CONVERSATION_TURNS);
    expect(turns[0].content.startsWith('turn 3 ')).toBe(true);
    expect(turns.every((t) => t.content.length === MAX_PROJECT_CONVERSATION_CHARS)).toBe(true);
  });

  it('stores nothing for an empty conversation', () => {
    expect(toProjectConversation([])).toBeUndefined();
    expect(toProjectConversation([{ role: 'user', content: 'Hi' }])?.turns).toHaveLength(1);
  });

  it('compares turns by content', () => {
    const turns = [{ role: 'user' as const, content: 'Hi' }];
    expect(sameTurns(turns, [{ role: 'user', content: 'Hi' }])).toBe(true);
    expect(sameTurns(turns, undefined)).toBe(false);
    expect(sameTurns([], undefined)).toBe(true);
  });

  it('turns a saved conversation back into chat messages, skipping malformed turns', () => {
    const restored = messagesFromProjectConversation(
      {
        turns: [
          { role: 'user', content: 'My specification' },
          { role: 'system', content: 'ignored' } as never,
          { role: 'assistant', content: 'Created it.' },
        ],
        updatedAt: '2026-11-08T00:00:00Z',
      },
      (role, content) => msg(role, content),
    );
    expect(restored.map((m: { role: string; content: string }) => [m.role, m.content])).toEqual([
      ['user', 'My specification'],
      ['assistant', 'Created it.'],
    ]);
  });

  it('restores nothing for a project saved before the conversation was kept', () => {
    // Older editors wrote no field at all; a hand-edited or exported file can carry null.
    const make = (role: string, content: string) => msg(role, content);
    expect(messagesFromProjectConversation(undefined, make)).toEqual([]);
    expect(messagesFromProjectConversation(null as never, make)).toEqual([]);
    expect(messagesFromProjectConversation({} as never, make)).toEqual([]);
  });

  it('restores nothing from a malformed field, and bounds what it restores', () => {
    const make = (role: string, content: string) => msg(role, content);
    expect(messagesFromProjectConversation({ turns: {} } as never, make)).toEqual([]);
    expect(messagesFromProjectConversation({ turns: 'x' } as never, make)).toEqual([]);
    expect(messagesFromProjectConversation({ turns: [null, 7, { role: 'user' }] } as never, make)).toEqual([]);
    expect(sameTurns([{ role: 'user', content: 'Hi' }], [null] as never)).toBe(false);

    const long = Array.from({ length: MAX_PROJECT_CONVERSATION_TURNS + 5 }, (_, i) => ({
      role: 'user' as const,
      content: `turn ${i} ${'x'.repeat(MAX_PROJECT_CONVERSATION_CHARS)}`,
    }));
    const restored = messagesFromProjectConversation({ turns: long, updatedAt: '' }, make);
    expect(restored).toHaveLength(MAX_PROJECT_CONVERSATION_TURNS);
    expect((restored[0] as { content: string }).content.startsWith('turn 5 ')).toBe(true);
    expect(restored.every((m: { content: string }) => m.content.length === MAX_PROJECT_CONVERSATION_CHARS)).toBe(true);
  });

  describe('LLM usage of each exchange (G13)', () => {
    // quizapplication@caedc43 buml/diagrams.json: 50 turns of {role, content}, no time, model or tokens.
    const usage = {
      model: 'gpt-x',
      provider: 'openai',
      inputTokens: 1200,
      outputTokens: 300,
      cachedTokens: 800,
      costUsd: 0.0042,
    };
    const t0 = new Date('2026-11-26T13:00:00.000Z');
    const t1 = new Date('2026-11-26T13:00:20.000Z');

    it('records the time of every turn, and the model and usage on the last reply of the exchange', () => {
      const turns = projectConversationTurns([
        msg('user', 'A shop', { createdAt: t0, turnUsage: { 'turn-1': usage } }),
        msg('assistant', 'Created Product.', { createdAt: t1 }),
        msg('assistant', 'Anything else?', { createdAt: t1 }),
        msg('user', 'No', { createdAt: t1 }),
      ]);
      expect(turns).toEqual([
        { role: 'user', content: 'A shop', at: t0.toISOString() },
        { role: 'assistant', content: 'Created Product.', at: t1.toISOString() },
        { role: 'assistant', content: 'Anything else?', at: t1.toISOString(), model: 'gpt-x', llmUsage: usage },
        { role: 'user', content: 'No', at: t1.toISOString() },
      ]);
    });

    it('keeps the latest report of an agent turn, and adds the agent turns of one exchange', () => {
      const first = withExchangeUsage([msg('user', 'A shop'), msg('assistant', 'Working')], 'turn-1', {
        model: 'gpt-x',
        inputTokens: 10,
      });
      expect(first.previous).toBeUndefined();
      const second = withExchangeUsage(first.messages, 'turn-1', { model: 'gpt-x', inputTokens: 25 });
      expect(second.previous).toEqual({ model: 'gpt-x', inputTokens: 10 });
      const third = withExchangeUsage(second.messages, undefined, { model: 'gpt-x', inputTokens: 5 });
      expect(third.previous).toBeUndefined();
      expect(projectConversationTurns(third.messages)[1].llmUsage).toEqual({ model: 'gpt-x', inputTokens: 30 });
    });

    it("files a late report of an earlier turn on that turn's exchange, not on the newest one", () => {
      // AssistantClient delivers late frames for an earlier turn; before, it went on the last user message
      // with no earlier report, so the total counted turn A twice (400 tokens, expected 300).
      const first = withExchangeUsage([msg('user', 'A shop')], 'turn-A', { model: 'gpt-x', inputTokens: 100 });
      const later = [...first.messages, msg('assistant', 'Working'), msg('user', 'Add a cart')];
      const late = withExchangeUsage(later, 'turn-A', { model: 'gpt-x', inputTokens: 300 });
      expect(late.previous).toEqual({ model: 'gpt-x', inputTokens: 100 });
      expect((late.messages[2] as { turnUsage?: unknown }).turnUsage).toBeUndefined();
      expect((late.messages[0] as { turnUsage?: unknown }).turnUsage).toEqual({
        'turn-A': { model: 'gpt-x', inputTokens: 300 },
      });
    });

    it('files a report of a turn whose exchange is gone nowhere, and returns its earlier report', () => {
      // After a new chat the turn's exchange is gone: the report must not land on the new chat's exchange.
      const earlier = { model: 'gpt-x', inputTokens: 100 };
      const late = withExchangeUsage(
        [msg('user', 'New chat')],
        'turn-A',
        { model: 'gpt-x', inputTokens: 300 },
        earlier,
      );
      expect(late.previous).toEqual(earlier);
      expect((late.messages[0] as { turnUsage?: unknown }).turnUsage).toBeUndefined();
    });

    it('keeps the usage when the conversation is restored from the project and saved again', () => {
      const turns = [
        { role: 'user' as const, content: 'A shop', at: t0.toISOString() },
        {
          role: 'assistant' as const,
          content: 'Created Product.',
          at: t1.toISOString(),
          model: 'gpt-x',
          llmUsage: usage,
        },
      ];
      const restored = messagesFromProjectConversation({ turns, updatedAt: '' }, (role, content) => msg(role, content));
      expect(projectConversationTurns(restored)).toEqual(turns);
    });

    it('drops a malformed usage or time read from a project file', () => {
      const restored = messagesFromProjectConversation(
        {
          turns: [
            { role: 'user', content: 'Hello', at: 'yesterday' },
            { role: 'assistant', content: 'Hi', at: t1.toISOString(), model: 'forged', llmUsage: { provider: 'x' } },
          ],
          updatedAt: '',
        } as never,
        (role, content) => msg(role, content),
      );
      expect(projectConversationTurns(restored)).toEqual([
        { role: 'user', content: 'Hello' },
        { role: 'assistant', content: 'Hi', at: t1.toISOString() },
      ]);
    });

    it('sees a turn whose usage arrived after its text as changed', () => {
      const plain = [{ role: 'assistant' as const, content: 'Done' }];
      expect(sameStoredTurns(plain, [{ role: 'assistant', content: 'Done', model: 'gpt-x', llmUsage: usage }])).toBe(
        false,
      );
      expect(sameStoredTurns(plain, [{ role: 'assistant', content: 'Done' }])).toBe(true);
    });
  });

  describe('with a stored API key', () => {
    afterEach(() => window.sessionStorage.clear());

    it('removes the key from the stored turns if it was pasted into the chat', () => {
      window.sessionStorage.setItem('besser_llm_api_key', 'sk-ant-secret123');
      window.sessionStorage.setItem('besser_llm_provider', 'anthropic');
      const turns = projectConversationTurns([msg('user', 'my key is sk-ant-secret123, use it')]);
      expect(turns).toEqual([{ role: 'user', content: 'my key is [API key removed], use it' }]);
    });
  });
});

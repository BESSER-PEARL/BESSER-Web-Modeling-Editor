/**
 * The project's running total of what the assistant chat used. Before it, a repo could not show what the chat
 * cost: quizapplication@caedc43 holds 50 turns of {role, content} only (gap G13).
 */
import { describe, expect, it } from 'vitest';

import { addTurnUsage, sumTurnUsages } from '../assistantUsage';

const NOW = '2026-12-01T10:00:00.000Z';

describe('addTurnUsage', () => {
  it('counts a turn once, however many cumulative reports it sends', () => {
    // The agent stamps every terminal reply of a turn with the totals so far.
    const first = { model: 'm1', provider: 'openai', inputTokens: 100, outputTokens: 10, cachedTokens: 40, costUsd: 0.002 };
    const last = { ...first, inputTokens: 300, outputTokens: 30, cachedTokens: 90, costUsd: 0.005 };
    let total = addTurnUsage(undefined, undefined, first, NOW);
    total = addTurnUsage(total, first, last, NOW);
    expect(total).toMatchObject({ turns: 1, inputTokens: 300, outputTokens: 30, cachedTokens: 90, costUsd: 0.005, unpricedTurns: 0, updatedAt: NOW });
    expect(total.byModel.m1).toMatchObject({ provider: 'openai', turns: 1, inputTokens: 300, costUsd: 0.005 });
  });

  it('keeps a total per model and counts the turns the agent could not price', () => {
    let total = addTurnUsage(undefined, undefined, { model: 'm1', inputTokens: 5, outputTokens: 1, costUsd: 0.25 }, NOW);
    total = addTurnUsage(total, undefined, { model: 'm2', inputTokens: 7, outputTokens: 2 }, NOW);
    expect(total).toMatchObject({ turns: 2, inputTokens: 12, outputTokens: 3, cachedTokens: 0, costUsd: 0.25, unpricedTurns: 1 });
    expect(Object.keys(total.byModel)).toEqual(['m1', 'm2']);
    expect(total.byModel.m2).toMatchObject({ turns: 1, costUsd: 0, unpricedTurns: 1 });
  });

  it('moves a turn to the model a later report names', () => {
    const early = { model: 'small', inputTokens: 10, outputTokens: 1, costUsd: 0.001 };
    const late = { model: 'big', inputTokens: 500, outputTokens: 50, costUsd: 0.05 };
    const total = addTurnUsage(addTurnUsage(undefined, undefined, early, NOW), early, late, NOW);
    expect(total).toMatchObject({ turns: 1, inputTokens: 500, costUsd: 0.05 });
    expect(Object.keys(total.byModel)).toEqual(['big']);
  });
});

describe('sumTurnUsages', () => {
  it('adds the agent turns of one exchange, named after the model that used the most', () => {
    expect(sumTurnUsages([
      { model: 'a', inputTokens: 1, outputTokens: 1, costUsd: 0.1 },
      { model: 'b', provider: 'openai', inputTokens: 10, outputTokens: 5, cachedTokens: 2, costUsd: 0.2 },
    ])).toEqual({ model: 'b', provider: 'openai', inputTokens: 11, outputTokens: 6, cachedTokens: 2, costUsd: 0.3 });
    expect(sumTurnUsages([{ model: 'a', costUsd: 0.1 }, { model: 'b' }])).toEqual({ model: 'a' });
    expect(sumTurnUsages([])).toBeUndefined();
  });
});

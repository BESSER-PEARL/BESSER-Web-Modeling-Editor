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
    const first = {
      model: 'm1',
      provider: 'openai',
      inputTokens: 100,
      outputTokens: 10,
      cachedTokens: 40,
      costUsd: 0.002,
    };
    const last = { ...first, inputTokens: 300, outputTokens: 30, cachedTokens: 90, costUsd: 0.005 };
    let total = addTurnUsage(undefined, undefined, first, NOW);
    total = addTurnUsage(total, first, last, NOW);
    expect(total).toMatchObject({
      turns: 1,
      inputTokens: 300,
      outputTokens: 30,
      cachedTokens: 90,
      costUsd: 0.005,
      unpricedTurns: 0,
      updatedAt: NOW,
    });
    expect(total.byModel.m1).toMatchObject({ provider: 'openai', turns: 1, inputTokens: 300, costUsd: 0.005 });
  });

  it('keeps a total per model and counts the turns the agent could not price', () => {
    let total = addTurnUsage(
      undefined,
      undefined,
      { model: 'm1', inputTokens: 5, outputTokens: 1, costUsd: 0.25 },
      NOW,
    );
    total = addTurnUsage(total, undefined, { model: 'm2', inputTokens: 7, outputTokens: 2 }, NOW);
    expect(total).toMatchObject({
      turns: 2,
      inputTokens: 12,
      outputTokens: 3,
      cachedTokens: 0,
      costUsd: 0.25,
      unpricedTurns: 1,
    });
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

  // modeling-agent websocket_protocol.rst: the classifier (luna) and the generation (sol) served one turn. The whole
  // turn went to byModel['gpt-6-sol'] and no gpt-6-luna bucket existed.
  const luna = {
    model: 'gpt-6-luna',
    provider: 'openai',
    inputTokens: 1100,
    outputTokens: 100,
    cachedTokens: 0,
    costUsd: 0.00016,
  };
  const sol = {
    model: 'gpt-6-sol',
    provider: 'openai',
    inputTokens: 3000,
    outputTokens: 1200,
    cachedTokens: 2000,
    costUsd: 0.0144,
  };
  const twoModels = {
    ...sol,
    inputTokens: 4100,
    outputTokens: 1300,
    cachedTokens: 2000,
    costUsd: 0.01456,
    models: [luna, sol],
  };

  it('books each model of a turn in its own bucket, the buckets adding up to the turn', () => {
    const total = addTurnUsage(undefined, undefined, twoModels, NOW);
    expect(total).toMatchObject({
      turns: 1,
      inputTokens: 4100,
      outputTokens: 1300,
      cachedTokens: 2000,
      costUsd: 0.01456,
    });
    expect(Object.keys(total.byModel).sort()).toEqual(['gpt-6-luna', 'gpt-6-sol']);
    expect(total.byModel['gpt-6-luna']).toMatchObject({
      provider: 'openai',
      turns: 1,
      inputTokens: 1100,
      outputTokens: 100,
      costUsd: 0.00016,
    });
    expect(total.byModel['gpt-6-sol']).toMatchObject({
      turns: 1,
      inputTokens: 3000,
      outputTokens: 1200,
      cachedTokens: 2000,
      costUsd: 0.0144,
    });
    const buckets = Object.values(total.byModel);
    const sum = (field: 'inputTokens' | 'outputTokens' | 'cachedTokens' | 'costUsd') =>
      buckets.reduce((n, b) => n + b[field], 0);
    expect(sum('inputTokens')).toBe(total.inputTokens);
    expect(sum('outputTokens')).toBe(total.outputTokens);
    expect(sum('cachedTokens')).toBe(total.cachedTokens);
    expect(sum('costUsd')).toBeCloseTo(total.costUsd, 9);
  });

  it('takes an earlier report back model by model', () => {
    // First report: the classifier only. The last one adds the generation model.
    const early = { ...luna, inputTokens: 500, outputTokens: 50, costUsd: 0.0001 };
    let total = addTurnUsage(undefined, undefined, early, NOW);
    total = addTurnUsage(total, early, twoModels, NOW);
    expect(total).toMatchObject({ turns: 1, inputTokens: 4100, costUsd: 0.01456 });
    expect(total.byModel['gpt-6-luna']).toMatchObject({ turns: 1, inputTokens: 1100, costUsd: 0.00016 });
    expect(total.byModel['gpt-6-sol']).toMatchObject({ turns: 1, inputTokens: 3000 });
    // And back again: a report naming one model takes back both rows.
    total = addTurnUsage(total, twoModels, { ...sol, costUsd: 0.0144 }, NOW);
    expect(total).toMatchObject({ turns: 1, inputTokens: 3000, costUsd: 0.0144 });
    expect(Object.keys(total.byModel)).toEqual(['gpt-6-sol']);
  });

  it('counts a model once in a turn when two providers served it', () => {
    const viaA = { model: 'm', provider: 'a', inputTokens: 10, outputTokens: 1, costUsd: 0.1 };
    const viaB = { model: 'm', provider: 'b', inputTokens: 20, outputTokens: 2 };
    const total = addTurnUsage(
      undefined,
      undefined,
      { ...viaB, inputTokens: 30, outputTokens: 3, models: [viaA, viaB] },
      NOW,
    );
    expect(total.byModel.m).toMatchObject({ turns: 1, inputTokens: 30, outputTokens: 3, costUsd: 0, unpricedTurns: 1 });
  });
});

describe('sumTurnUsages', () => {
  it('adds the agent turns of one exchange, named after the model that used the most', () => {
    expect(
      sumTurnUsages([
        { model: 'a', inputTokens: 1, outputTokens: 1, costUsd: 0.1 },
        { model: 'b', provider: 'openai', inputTokens: 10, outputTokens: 5, cachedTokens: 2, costUsd: 0.2 },
      ]),
    ).toEqual({ model: 'b', provider: 'openai', inputTokens: 11, outputTokens: 6, cachedTokens: 2, costUsd: 0.3 });
    expect(sumTurnUsages([{ model: 'a', costUsd: 0.1 }, { model: 'b' }])).toEqual({ model: 'a' });
    expect(sumTurnUsages([])).toBeUndefined();
  });
});

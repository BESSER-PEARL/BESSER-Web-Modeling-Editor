import type { AssistantTurnUsage, AssistantUsageTotals, ProjectAssistantUsage } from '../types/project';

const roundUsd = (value: number): number => Math.round(value * 1e6) / 1e6;

const emptyTotals = (): AssistantUsageTotals => ({
  turns: 0, inputTokens: 0, outputTokens: 0, cachedTokens: 0, costUsd: 0, unpricedTurns: 0,
});

/** Add (`sign` 1) or take back (`sign` -1) one turn's usage. */
function apply<T extends AssistantUsageTotals>(totals: T, usage: AssistantTurnUsage, sign: 1 | -1): T {
  return {
    ...totals,
    turns: totals.turns + sign,
    inputTokens: totals.inputTokens + sign * (usage.inputTokens ?? 0),
    outputTokens: totals.outputTokens + sign * (usage.outputTokens ?? 0),
    cachedTokens: totals.cachedTokens + sign * (usage.cachedTokens ?? 0),
    costUsd: roundUsd(totals.costUsd + sign * (usage.costUsd ?? 0)),
    unpricedTurns: totals.unpricedTurns + (usage.costUsd === undefined ? sign : 0),
  };
}

/**
 * The project's totals with one report of an agent turn added. Every report carries the turn's totals so far,
 * so `previous` (the turn's earlier report, if any) is taken back first: a turn counts once.
 */
export function addTurnUsage(
  total: ProjectAssistantUsage | undefined, previous: AssistantTurnUsage | undefined, next: AssistantTurnUsage, now: string,
): ProjectAssistantUsage {
  let result: ProjectAssistantUsage = total ? { ...total, byModel: { ...total.byModel } } : { ...emptyTotals(), byModel: {}, updatedAt: now };
  const byModel = result.byModel;
  if (previous) {
    result = apply(result, previous, -1);
    const bucket = byModel[previous.model];
    if (bucket) {
      const reduced = apply(bucket, previous, -1);
      if (reduced.turns > 0) byModel[previous.model] = reduced;
      else delete byModel[previous.model];
    }
  }
  result = apply(result, next, 1);
  byModel[next.model] = apply(byModel[next.model] ?? { ...emptyTotals(), ...(next.provider ? { provider: next.provider } : {}) }, next, 1);
  return { ...result, byModel, updatedAt: now };
}

/** The usage of several agent turns (one exchange of the chat), named after the model that used the most tokens. */
export function sumTurnUsages(usages: readonly AssistantTurnUsage[]): AssistantTurnUsage | undefined {
  if (usages.length === 0) return undefined;
  const size = (u: AssistantTurnUsage) => (u.inputTokens ?? 0) + (u.outputTokens ?? 0);
  const main = usages.reduce((best, u) => (size(u) > size(best) ? u : best));
  const sum = (field: 'inputTokens' | 'outputTokens' | 'cachedTokens') =>
    usages.some((u) => u[field] !== undefined) ? { [field]: usages.reduce((n, u) => n + (u[field] ?? 0), 0) } : {};
  const priced = usages.every((u) => u.costUsd !== undefined);
  return {
    model: main.model,
    ...(main.provider ? { provider: main.provider } : {}),
    ...sum('inputTokens'),
    ...sum('outputTokens'),
    ...sum('cachedTokens'),
    ...(priced ? { costUsd: roundUsd(usages.reduce((n, u) => n + (u.costUsd ?? 0), 0)) } : {}),
  };
}

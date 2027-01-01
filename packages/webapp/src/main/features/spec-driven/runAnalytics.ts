import {
  errorProperties,
  track,
  type SpecRunProperties,
  type SpecRunStage,
  type SpecRunTier,
  type SpecRunStopReason,
} from '../../shared/services/analytics/events';
import type { SpecDrivenConfig } from '../../shared/services/specDrivenConfig';
import type { SpecDrivenRunResult } from './hooks/useSpecDrivenTrigger';
import { unresolvedBlockerCount } from './state/specDrivenSlice';

/** The run being tracked: its set-up properties and when it began (`Date.now()`). */
export interface RunAnalytics {
  properties: SpecRunProperties;
  startedAt: number;
}

/** What a terminal path knows beyond the run result. */
export interface RunFinishDetails {
  stage?: SpecRunStage;
  error?: unknown;
  /** Set by the server's CANCELLED event: `abandoned` = stopped after the client disconnected. */
  cancelReason?: 'user' | 'abandoned' | SpecRunStopReason;
  eventsReceived?: number;
  /** What was built when that is not a web app, for the notification; never sent. */
  product?: string;
  /** From the `done` event. */
  stats?: { fileCount?: number; changedFileCount?: number; tokensUsed?: number; isZip?: boolean };
}

/** Every model id the server's catalog names; any other id is text the user typed and is never sent. */
export function catalogModelIds(cfg: SpecDrivenConfig): ReadonlySet<string> {
  return new Set([
    ...cfg.providers.flatMap((provider) => provider.models.map((model) => model.id)),
    ...cfg.free_tier.models.map((model) => model.id),
    ...Object.values(cfg.default_models),
  ]);
}

export function runProperties(input: {
  tier: SpecRunTier;
  provider: string;
  llmModel?: string;
  /** From `catalogModelIds`; without it no model id is sent. */
  catalogModels?: ReadonlySet<string>;
  runMode?: 'generate' | 'modify';
  explicitMode: boolean;
  maxCostUsd?: number;
  maxRuntimeSeconds?: number;
  targetGenerator?: string;
  primaryKind?: string;
  skipDeterministic?: boolean;
  reattached?: boolean;
}): SpecRunProperties {
  return {
    run_mode: input.runMode,
    tier: input.tier,
    provider: input.provider,
    llm_model: input.llmModel && input.catalogModels?.has(input.llmModel) ? input.llmModel : undefined,
    explicit_mode: input.explicitMode,
    has_budget: input.maxCostUsd !== undefined || input.maxRuntimeSeconds !== undefined,
    max_cost_usd: input.maxCostUsd,
    max_runtime_s: input.maxRuntimeSeconds,
    target_generator: input.targetGenerator,
    primary_kind: input.primaryKind,
    skip_deterministic: input.skipDeterministic === true,
    reattached: input.reattached === true,
  };
}

/** Send the one terminal event of a run: completed, cancelled or failed. */
export function trackRunFinished(
  run: RunAnalytics | null,
  result: SpecDrivenRunResult,
  details: RunFinishDetails = {},
): void {
  if (!run) return;
  const base = {
    ...run.properties,
    duration_ms: Math.max(0, Date.now() - run.startedAt),
    cost_usd: result.costUsd,
  };
  if (result.ok) {
    const unenforced = result.verificationCounts?.shippedUnenforced ?? 0;
    const unverified = result.unverified === true;
    const unresolved = unresolvedBlockerCount(result);
    track('spec_run_completed', {
      ...base,
      outcome: result.incomplete
        ? 'incomplete'
        : unenforced > 0
          ? 'unenforced'
          : unverified
            ? 'unverified'
            : (unresolved ?? 0) > 0
              ? 'unresolved'
              : 'success',
      generator_used: result.generatorUsed,
      file_count: details.stats?.fileCount,
      changed_file_count: details.stats?.changedFileCount,
      tokens_used: details.stats?.tokensUsed,
      is_zip: details.stats?.isZip,
      blocker_count: result.blockerCount ?? 0,
      unverified,
      not_confirmed_count: result.notConfirmedCount,
      unresolved_blocker_count: unresolved,
      verified: result.verificationCounts?.verified,
      found_in_code: result.verificationCounts?.foundInCode,
      not_verified: result.verificationCounts?.notVerified,
      shipped_unenforced: result.verificationCounts?.shippedUnenforced,
    });
    return;
  }
  const stage = details.stage ?? 'server';
  if (result.errorCode === 'CANCELLED') {
    track('spec_run_cancelled', { ...base, reason: details.cancelReason ?? 'user', stage });
    return;
  }
  track('spec_run_failed', {
    ...base,
    ...(details.error !== undefined ? errorProperties(details.error) : {}),
    error_code: result.errorCode ?? 'INTERNAL',
    stage,
    events_received: details.eventsReceived,
  });
}

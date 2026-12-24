/**
 * Snapshot normalizer for UML models stored outside a project's diagrams. The
 * v3 → v4 lift itself is `liftV3ToV4` from `@besser/wme`, which every caller
 * uses directly; `isV3Format` is the one v3 detector.
 */
import { isV3Format, isV4Format, liftV3ToV4, normalizeV4Model } from '@besser/wme';

/**
 * Normalize a UML model *snapshot* — one that bypasses the editor on its way
 * to persistence (agent base models in ``besser_agentBaseModels``, saved
 * configuration snapshots in ``besser_agentConfigs``, user-profile models in
 * ``besser_userProfiles``, inline ``config.personalizedVariants[].model``
 * entries, and bundled models in imported project envelopes).
 *
 * Every snapshot must be canonical v4 at rest:
 *  - v4 input → ``normalizeV4Model`` (idempotent canonicalization);
 *  - v3 input (develop-era exports / pre-migration localStorage) →
 *    ``liftV3ToV4`` with ``generic`` (``convertV3ToV4`` then
 *    ``normalizeV4Model``, whatever the diagram type), which lifts legacy flat
 *    agent transitions (top-level ``condition``/``conditionValue``) into the
 *    nested ``edge.data.transitionType`` + ``predefined``/``custom`` shape;
 *  - anything else passes through untouched (null-safe, mirrors the
 *    develop-branch ``normalizeAgentModel`` behavior).
 *
 * Pure: never mutates its input. Works for any UML diagram type — the v4
 * equivalent of develop's agent-only ``normalizeAgentModel``.
 */
export function normalizeUmlModelSnapshot<T>(model: T): T {
  if (!model || typeof model !== 'object') return model;
  if (isV4Format(model)) return normalizeV4Model(model) as T;
  // Like an import, tolerate a v3 snapshot that omits an empty relationships table.
  const candidate = model as Record<string, unknown>;
  const v3 = candidate.elements && !candidate.relationships ? { ...candidate, relationships: {} } : candidate;
  if (isV3Format(v3)) return liftV3ToV4(v3, { generic: true }) as T;
  return model;
}

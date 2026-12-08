/**
 * Snapshot normalizer for UML models stored outside a project's diagrams. The
 * v3 → v4 lift itself is `liftV3ToV4` from `@besser/wme`, which every caller
 * uses directly; `isV3Format` is the one v3 detector.
 */
import { UnsupportedV3DiagramTypeError, isV3Format, isV4Format, liftV3ToV4, normalizeV4Model } from '@besser/wme';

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
 *    ``liftV3ToV4``, the one v3 → v4 lift, which also lifts legacy flat
 *    agent transitions (top-level ``condition``/``conditionValue``) into the
 *    nested ``edge.data.transitionType`` + ``predefined``/``custom`` shape;
 *  - anything else, and a v3 model whose diagram type the lift refuses,
 *    passes through untouched (null-safe, mirrors the
 *    develop-branch ``normalizeAgentModel`` behavior).
 *
 * Pure: never mutates its input. Works for any UML diagram type — the v4
 * equivalent of develop's agent-only ``normalizeAgentModel``.
 */
export function normalizeUmlModelSnapshot<T>(model: T): T {
  if (!model || typeof model !== 'object') return model;
  if (isV4Format(model)) return normalizeV4Model(model) as T;
  if (isV3Format(model)) {
    try {
      return liftV3ToV4(model) as T;
    } catch (error) {
      // Not a diagram type the lift knows: the snapshot stays as it is.
      if (error instanceof UnsupportedV3DiagramTypeError) return model;
      throw error;
    }
  }
  return model;
}

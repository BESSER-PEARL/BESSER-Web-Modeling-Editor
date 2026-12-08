/**
 * Collapses the per-element personalization specs authored on a `UserDiagram`
 * into a single flat `AgentConfigurationPayload` fragment for generation/deploy.
 *
 * A user profile carries personalization specs on its elements — at the profile
 * level (root `User` box) and at the attribute level (each criterion row). The
 * backend's generation `configuration` is still one flat, profile-level object,
 * so this walks the model and merges every spec into that shape.
 *
 * Merge order (last wins): defaults → root `User` spec → other box specs →
 * attribute specs, all in document order. Attribute-level detail therefore wins
 * over profile-level, matching "the most specific spec applies". The mapped
 * `configuration` is **sparse** — only keys that some spec actually set appear,
 * so callers can merge it onto their own defaults without clobbering.
 *
 * `specs` preserves the lossless per-source list (which element set what) so the
 * full per-attribute detail is still available inline in the shipped
 * `user_profile` model even though the flat `configuration` collapses it.
 */

import type { UMLModel, UserPersonalizationSpec } from '@besser/wme';
import { isPersonalizationSpecEmpty, isUserPersonalizationSpec } from '@besser/wme';
import type { AgentConfigurationPayload } from '../types/agent-config';

/** Root class name of the user metamodel — the profile-level element. */
const ROOT_CLASS_NAME = 'User';

/** Nested objects are collapsed independently, so allow partial style objects. */
export type AggregatedConfiguration = Partial<Omit<AgentConfigurationPayload, 'interfaceStyle' | 'voiceStyle'>> & {
  interfaceStyle?: Partial<AgentConfigurationPayload['interfaceStyle']>;
  voiceStyle?: Partial<AgentConfigurationPayload['voiceStyle']>;
};

export type PersonalizationSource = 'profile' | 'box' | 'attribute';

export interface PersonalizationSpecEntry {
  source: PersonalizationSource;
  /** Human-readable origin: the box class name, or `class.attribute` for a criterion. */
  label: string;
  spec: UserPersonalizationSpec;
}

export interface AggregatedPersonalization {
  configuration: AggregatedConfiguration;
  specs: PersonalizationSpecEntry[];
}

/**
 * Prefer profile-authored rules over older saved configuration mappings, but
 * only when some profile really carries rules: every project has a UserDiagram.
 */
export const usesProfileAuthoredPersonalization = (models: Array<UMLModel | null | undefined>): boolean =>
  models.some((model) => model?.type === 'UserDiagram' && aggregateProfilePersonalization(model).specs.length > 0);

/** When a stored profile and a project diagram share an id, use the project's current model. */
export const mergeProfileModels = (
  stored: Array<{ id: string; model: UMLModel }>,
  project: Array<{ id: string; model: UMLModel }>,
): UMLModel[] => Array.from(new Map([...stored, ...project].map(({ id, model }) => [id, model])).values());

/** Fold one spec's set fields onto the accumulating sparse configuration (last wins). */
const applySpec = (config: AggregatedConfiguration, spec: UserPersonalizationSpec): void => {
  const { presentation, modality, content } = spec;

  if (presentation) {
    const style: Partial<AgentConfigurationPayload['interfaceStyle']> = { ...config.interfaceStyle };
    if (presentation.size !== undefined) style.size = presentation.size;
    if (presentation.font !== undefined) style.font = presentation.font;
    if (presentation.lineSpacing !== undefined) style.lineSpacing = presentation.lineSpacing;
    if (presentation.alignment !== undefined) style.alignment = presentation.alignment;
    if (presentation.color !== undefined && presentation.color !== '') style.color = presentation.color;
    if (presentation.contrast !== undefined) style.contrast = presentation.contrast;
    if (Object.keys(style).length) config.interfaceStyle = style;
    if (presentation.language !== undefined) config.agentLanguage = presentation.language;
    const tone = presentation.conversationalTone ?? presentation.style;
    if (tone !== undefined) config.conversationalTone = tone;
    if (presentation.explanationStyle !== undefined) config.explanationStyle = presentation.explanationStyle;
    if (presentation.languageComplexity !== undefined) config.languageComplexity = presentation.languageComplexity;
    if (presentation.sentenceLength !== undefined) config.sentenceLength = presentation.sentenceLength;
    if (presentation.useAbbreviations !== undefined) config.useAbbreviations = presentation.useAbbreviations;
  }

  if (modality) {
    if (modality.inputModalities && modality.inputModalities.length) {
      config.inputModalities = [...modality.inputModalities];
    }
    if (modality.outputModalities && modality.outputModalities.length) {
      config.outputModalities = [...modality.outputModalities];
    }
    if (modality.voiceGender !== undefined || modality.voiceSpeed !== undefined) {
      const voice: Partial<AgentConfigurationPayload['voiceStyle']> = { ...config.voiceStyle };
      if (modality.voiceGender !== undefined) voice.gender = modality.voiceGender;
      if (modality.voiceSpeed !== undefined) voice.speed = modality.voiceSpeed;
      if (Object.keys(voice).length) config.voiceStyle = voice;
    }
  }

  if (content) {
    if (content.adaptContentToUserProfile !== undefined) {
      config.adaptContentToUserProfile = content.adaptContentToUserProfile;
    }
  }
};

/**
 * Walk a `UserDiagram` model and aggregate every element personalization spec
 * into a sparse flat configuration plus a lossless per-source list.
 */
export const aggregateProfilePersonalization = (model: UMLModel | null | undefined): AggregatedPersonalization => {
  const configuration: AggregatedConfiguration = {};
  const specs: PersonalizationSpecEntry[] = [];

  const nodes = (Array.isArray((model as any)?.nodes) ? (model as any).nodes : []) as any[];
  const boxes = nodes.filter((node) => node?.type === 'UserModelName');

  // Root User box first (profile-level spec), then remaining boxes in node
  // order, then all attribute specs in each box's row order. Ordering the
  // fold this way makes attribute specs win over box specs, and any box spec
  // win over the root profile spec.
  const rootBox = boxes.find((node) => node.data?.className === ROOT_CLASS_NAME);
  const otherBoxes = boxes.filter((node) => node !== rootBox);
  const orderedBoxes = rootBox ? [rootBox, ...otherBoxes] : otherBoxes;

  const attributeEntries: PersonalizationSpecEntry[] = [];

  for (const box of orderedBoxes) {
    const data = box.data ?? {};
    const className: string = data.className || data.name || 'element';

    if (isUserPersonalizationSpec(data.personalization) && !isPersonalizationSpecEmpty(data.personalization)) {
      specs.push({
        source: box === rootBox ? 'profile' : 'box',
        label: className,
        spec: data.personalization as UserPersonalizationSpec,
      });
    }

    const rows: any[] = Array.isArray(data.attributes) ? data.attributes : [];
    for (const row of rows) {
      if (isUserPersonalizationSpec(row?.personalization) && !isPersonalizationSpecEmpty(row.personalization)) {
        const attrName =
          String(row.name || '')
            .split(/[<>=]/)[0]
            .trim() || row.id;
        attributeEntries.push({
          source: 'attribute',
          label: `${className}.${attrName}`,
          spec: row.personalization as UserPersonalizationSpec,
        });
      }
    }
  }

  specs.push(...attributeEntries);

  // Fold box specs first (root profile → other boxes), attribute specs last.
  for (const entry of specs) {
    applySpec(configuration, entry.spec);
  }

  return { configuration, specs };
};

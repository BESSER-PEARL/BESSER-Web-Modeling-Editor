import { describe, it, expect } from 'vitest';
import type { UMLModel } from '@besser/wme';
import {
  aggregateProfilePersonalization,
  mergeProfileModels,
  usesProfileAuthoredPersonalization,
} from '../personalization-aggregation';
import { box, link, row, userDiagram } from './userDiagramFixtures';
// (co-located in shared/utils — consumed by both the generation and deploy features)

/**
 * Build a minimal UserDiagram model carrying personalization specs on the root
 * User box and/or an attribute row, mirroring what buildUserDiagramModel emits.
 */
const modelWith = (opts: { userSpec?: any; ageSpec?: any }): UMLModel =>
  userDiagram(
    [
      box('u1', 'User', { personalization: opts.userSpec }),
      box('pi1', 'Personal_Information', {
        rows: [
          row('a1', 'age', '18', {
            attributeOperator: '>=',
            attributeId: 'a-pi-age',
            ...(opts.ageSpec ? { personalization: opts.ageSpec } : {}),
          }),
        ],
      }),
    ],
    [link('r1', 'u1', 'pi1')],
  );

describe('aggregateProfilePersonalization', () => {
  it('uses profile-based generation only when a profile carries personalization rules', () => {
    // Every default project has a UserDiagram; one without rules must not hide
    // a develop user's saved legacy profile -> configuration mappings.
    expect(usesProfileAuthoredPersonalization([])).toBe(false);
    expect(usesProfileAuthoredPersonalization([modelWith({})])).toBe(false);
    expect(
      usesProfileAuthoredPersonalization([modelWith({ userSpec: { presentation: { language: 'french' } } })]),
    ).toBe(true);
    expect(
      usesProfileAuthoredPersonalization([
        modelWith({}),
        modelWith({ ageSpec: { gui: { presentation: { size: 'large' } } } }),
      ]),
    ).toBe(true);
  });

  it('uses the project copy when a stored profile has the same id', () => {
    const oldModel = modelWith({});
    const currentModel = modelWith({ userSpec: { presentation: { language: 'french' } } });
    expect(mergeProfileModels([{ id: 'same', model: oldModel }], [{ id: 'same', model: currentModel }])).toEqual([
      currentModel,
    ]);
  });
  it('returns empty configuration and no specs when nothing is set', () => {
    const { configuration, specs } = aggregateProfilePersonalization(modelWith({}));
    expect(configuration).toEqual({});
    expect(specs).toHaveLength(0);
  });

  it('maps a profile-level spec onto the flat configuration (sparse)', () => {
    const { configuration, specs } = aggregateProfilePersonalization(
      modelWith({
        userSpec: {
          presentation: { size: 16, font: 'serif', languageComplexity: 'simple', useAbbreviations: true },
        },
      }),
    );
    expect(configuration.interfaceStyle).toEqual({ size: 16, font: 'serif' });
    expect(configuration.languageComplexity).toBe('simple');
    expect(configuration.useAbbreviations).toBe(true);
    // Sparse: nothing else set.
    expect(configuration.voiceStyle).toBeUndefined();
    expect(configuration.outputModalities).toBeUndefined();
    expect(specs).toHaveLength(1);
    expect(specs[0]).toMatchObject({ source: 'profile', label: 'User' });
  });

  it('maps presentation language and style onto agentLanguage/conversationalTone', () => {
    const { configuration } = aggregateProfilePersonalization(
      modelWith({
        userSpec: {
          presentation: { language: 'french', style: 'formal', languageComplexity: 'simple' },
        },
      }),
    );
    expect(configuration.agentLanguage).toBe('french');
    expect(configuration.conversationalTone).toBe('formal');
    expect(configuration.languageComplexity).toBe('simple');
  });

  it('maps modality onto top-level modalities and voiceStyle', () => {
    const { configuration } = aggregateProfilePersonalization(
      modelWith({
        userSpec: {
          modality: {
            inputModalities: ['text'],
            outputModalities: ['voice', 'text'],
            voiceGender: 'female',
            voiceSpeed: 1.2,
          },
        },
      }),
    );
    expect(configuration.inputModalities).toEqual(['text']);
    expect(configuration.outputModalities).toEqual(['voice', 'text']);
    expect(configuration.voiceStyle).toEqual({ gender: 'female', speed: 1.2 });
  });

  it('lets an attribute spec win over the profile spec (attribute merged last)', () => {
    const { configuration, specs } = aggregateProfilePersonalization(
      modelWith({
        userSpec: { presentation: { size: 14, contrast: 'low' } },
        ageSpec: { presentation: { size: 22 } },
      }),
    );
    // size overridden by the attribute; contrast retained from the profile.
    expect(configuration.interfaceStyle).toEqual({ size: 22, contrast: 'low' });
    expect(specs.map((s) => s.source)).toEqual(['profile', 'attribute']);
    expect(specs[1].label).toBe('Personal_Information.age');
  });

  it('is null-safe', () => {
    expect(aggregateProfilePersonalization(null)).toEqual({ configuration: {}, specs: [] });
    expect(aggregateProfilePersonalization(undefined)).toEqual({ configuration: {}, specs: [] });
  });
});

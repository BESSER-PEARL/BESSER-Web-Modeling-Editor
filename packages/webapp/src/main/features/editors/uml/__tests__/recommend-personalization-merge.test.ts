import { describe, expect, it } from 'vitest';
import { mergeRecommendedChanges } from '../RecommendPersonalizationDialog';

describe('mergeRecommendedChanges', () => {
  it('updates selected fields and preserves other rules, including GUI rules', () => {
    const existing = {
      presentation: { language: 'English', sentenceLength: 'short' },
      modality: { voiceSpeed: 'slow' },
      gui: { presentation: { size: 'large' } },
    } as any;
    const result = mergeRecommendedChanges(existing, [
      { field: 'presentation.agentLanguage', from: 'English', to: 'French', enabled: true },
      { field: 'modality.inputModalities', from: [], to: ['voice'], enabled: false },
    ]);
    expect(result).toEqual({ ...existing, presentation: { language: 'French', sentenceLength: 'short' } });
    expect(existing.presentation.language).toBe('English');
  });

  it('leaves existing rules untouched when no changes are selected', () => {
    const existing = { content: { adaptContentToUserProfile: true } };
    expect(
      mergeRecommendedChanges(existing, [
        { field: 'content.adaptContentToUserProfile', from: true, to: false, enabled: false },
      ]),
    ).toBe(existing);
    expect(mergeRecommendedChanges(undefined, [])).toBeUndefined();
  });
});

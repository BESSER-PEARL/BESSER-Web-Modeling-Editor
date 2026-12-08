import { describe, expect, it } from 'vitest';
import { cleanPersonalizationSpec, PERSONALIZATION_OPTIONS } from '@besser/wme';

describe('shared personalization fields', () => {
  it('preserves GUI settings when an agent field is edited and prunes unset values', () => {
    expect(
      cleanPersonalizationSpec({
        presentation: { language: 'italian', sentenceLength: 'original' },
        gui: { presentation: { size: 24 }, modality: { readAloud: true } },
      }),
    ).toMatchObject({
      presentation: { language: 'italian' },
      gui: { presentation: { size: 24 }, modality: { readAloud: true } },
    });
    expect(cleanPersonalizationSpec({ presentation: { language: 'original' } })).toBeUndefined();
    expect(PERSONALIZATION_OPTIONS.language).toContain('italian');
  });
});

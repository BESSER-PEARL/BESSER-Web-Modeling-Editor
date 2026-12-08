/** A done event says when the run's model sync changed the model; the card keeps what it adds. */
import { describe, expect, it } from 'vitest';

import { applySpecDrivenEvent } from '../specDrivenSlice';
import type { SpecDrivenMessageState } from '../../types';

const CARD: SpecDrivenMessageState = { phases: [], warnings: [], text: '', status: 'running' };
const done = {
  event: 'done',
  downloadUrl: '/d',
  fileName: 'app.zip',
  isZip: true,
  recipe: {},
  mode: 'modify',
} as const;

describe('a done event of a run whose model sync changed the model', () => {
  it('keeps what the changed model adds', () => {
    const card = applySpecDrivenEvent(CARD, {
      ...done,
      updatedModel: {
        url: `/besser_api/spec-driven/download/${'a'.repeat(32)}/model`,
        changes: ['class Payment added from the request'],
      },
    });
    expect(card.updatedModel).toEqual({ changes: ['class Payment added from the request'] });
  });

  it('offers nothing for a run that changed no model, or from an older backend', () => {
    expect(applySpecDrivenEvent(CARD, { ...done, updatedModel: null }).updatedModel).toBeUndefined();
    expect(applySpecDrivenEvent(CARD, done).updatedModel).toBeUndefined();
  });
});

/** A done event says when the user's "Finish now" ended the run's work; the card keeps it. */
import { describe, expect, it } from 'vitest';

import { applySpecDrivenEvent } from '../specDrivenSlice';
import type { SpecDrivenMessageState } from '../../types';

const CARD: SpecDrivenMessageState = { phases: [], warnings: [], text: '', status: 'running' };

describe('a done event of a run finished early', () => {
  const done = { event: 'done', downloadUrl: '/d', fileName: 'app.zip', isZip: true, recipe: {} } as const;

  it('marks the card', () => {
    expect(applySpecDrivenEvent(CARD, { ...done, finishedEarly: true }).finishedEarly).toBe(true);
  });

  it('leaves a card from an older backend unmarked', () => {
    expect(applySpecDrivenEvent(CARD, done).finishedEarly).toBeUndefined();
  });
});

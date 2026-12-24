/**
 * The `checklist` event: the agent's task list with each item's state, sent each time it changes.
 * The card keeps the latest one; an older backend sends none and the card has no checklist.
 */
import { describe, expect, it } from 'vitest';

import { applySpecDrivenEvent } from '../specDrivenSlice';
import type { SpecDrivenEvent, SpecDrivenMessageState } from '../../types';

const CARD: SpecDrivenMessageState = { phases: [], warnings: [], text: '', status: 'running' };

describe('checklist events', () => {
  it('replace the card checklist with the latest one', () => {
    const first: SpecDrivenEvent = {
      event: 'checklist',
      items: [
        { id: 1, text: 'Restyle the order list.', state: 'open' },
        { id: 2, text: 'Add a footer.', state: 'open' },
      ],
    };
    const second: SpecDrivenEvent = {
      event: 'checklist',
      items: [
        { id: 1, text: 'Restyle the order list.', state: 'done' },
        { id: 2, text: 'Add a footer.', state: 'blocked' },
      ],
    };
    const card = [first, second].reduce(applySpecDrivenEvent, CARD);
    expect(card.checklist).toEqual(second.items);
    expect(card.phases).toEqual([]);
  });

  it('drop malformed items', () => {
    const card = applySpecDrivenEvent(CARD, {
      event: 'checklist',
      items: [
        { id: 1, text: 'Keep me.', state: 'done' },
        { id: 2, text: 'Unknown state.', state: 'later' },
        { id: '3', text: 'String id.', state: 'open' },
        null,
      ],
    } as unknown as SpecDrivenEvent);
    expect(card.checklist).toEqual([{ id: 1, text: 'Keep me.', state: 'done' }]);
  });

  it('leave a card without one when the backend sends none', () => {
    const card = applySpecDrivenEvent(CARD, { event: 'phase', phase: 'customize', message: 'x' });
    expect(card.checklist).toBeUndefined();
  });
});

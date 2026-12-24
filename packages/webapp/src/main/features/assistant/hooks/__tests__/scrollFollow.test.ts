/** BESSER#854: auto-scroll stopped after the user's first message on experimental. */
import { describe, expect, it } from 'vitest';

import { followsAfterScroll } from '../scrollFollow';

describe('followsAfterScroll', () => {
  // Recorded live: the scroll to the bottom on send, then the typing
  // indicator added 52 px in the same frame, so the scroll event read 52 px
  // from the bottom and following stopped although nobody scrolled.
  it('keeps following when content grew after our own scroll to the bottom', () => {
    expect(followsAfterScroll({ following: true, atBottom: false, scrolledUp: false })).toBe(true);
  });

  it('stops following when the user scrolls up', () => {
    expect(followsAfterScroll({ following: true, atBottom: false, scrolledUp: true })).toBe(false);
  });

  it('follows again once the user is back at the bottom', () => {
    expect(followsAfterScroll({ following: false, atBottom: true, scrolledUp: false })).toBe(true);
  });

  it('does not start following on a scroll down that stops short of the bottom', () => {
    expect(followsAfterScroll({ following: false, atBottom: false, scrolledUp: false })).toBe(false);
  });
});

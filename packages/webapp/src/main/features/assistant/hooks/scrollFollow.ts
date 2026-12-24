/** Within this many pixels of the bottom the message list counts as at the bottom. */
export const AT_BOTTOM_TOLERANCE_PX = 40;

/**
 * Whether the message list keeps following new content after a scroll event.
 *
 * Following our own scroll to the bottom, content added in the same frame
 * (a typing indicator, a reply) can leave the list short of the bottom: that
 * must not stop following. Only reaching the bottom or a scroll up, which only
 * the user makes, changes it (BESSER#854).
 */
export function followsAfterScroll(state: { following: boolean; atBottom: boolean; scrolledUp: boolean }): boolean {
  if (state.atBottom) return true;
  return state.scrolledUp ? false : state.following;
}

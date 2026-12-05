// Must stay first: it repairs globalThis.localStorage before any import that
// reads storage while loading (see storage-shim.ts).
import './storage-shim';

import '@testing-library/jest-dom';
import { afterAll, vi } from 'vitest';

// Initialise i18next before any component renders so that t() resolves to real
// (English) strings in unit tests instead of returning raw keys. English is
// bundled, so its translations are available immediately after import.
import i18n from '../main/shared/i18n';
void i18n.changeLanguage('en');

// Radix FocusScope (inside every Dialog, AlertDialog and Popover) restores focus
// from a setTimeout(0) that it queues when it unmounts. Testing Library unmounts
// the last test's tree in afterEach, and Vitest may tear jsdom down before that
// timer runs: the timer then builds a Node CustomEvent, jsdom's dispatchEvent
// rejects it, and the whole run fails on an "unhandled error" from whichever file
// ran last. Waiting one timer turn here, after every afterEach, lets those timers
// run while jsdom is still installed. Fake timers never fire on their own, so
// there is nothing to wait for then.
afterAll(async () => {
  if (vi.isFakeTimers()) return;
  await new Promise((resolve) => setTimeout(resolve, 0));
});

// jsdom has no CSS.escape; browsers do.
if (!globalThis.CSS?.escape) {
  (globalThis as unknown as { CSS: unknown }).CSS = {
    ...globalThis.CSS,
    escape: (value: string) =>
      value.replace(/[\n\r\f]/g, (char) => `\${char.charCodeAt(0).toString(16)} `).replace(/["\'\]]/g, '\$&'),
  };
}

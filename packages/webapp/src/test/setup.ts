// Must stay first: it repairs globalThis.localStorage before any import that
// reads storage while loading (see storage-shim.ts).
import './storage-shim';

import '@testing-library/jest-dom';
import { afterAll, vi } from 'vitest';

// jsdom has no canvas backend, but @besser/wme's SVG text-measurement helpers
// (packages/library/lib/utils/textUtils.ts) call `canvas.getContext('2d')` at
// module-eval time. Any webapp test that transitively imports @besser/wme
// (directly, or via a hook/component that does) crashes on import without
// this — matches the identical mock in packages/library/tests/setup.ts.
class MockCanvasRenderingContext2D {
  font = '';
  measureText(text: string) {
    return { width: text.length * 8 };
  }
  fillRect() {}
  clearRect() {}
  getImageData() {
    return { data: [] };
  }
  putImageData() {}
  createImageData() {
    return { data: [] };
  }
  setTransform() {}
  resetTransform() {}
  drawImage() {}
  save() {}
  restore() {}
  beginPath() {}
  moveTo() {}
  lineTo() {}
  closePath() {}
  stroke() {}
  fill() {}
  translate() {}
  scale() {}
  rotate() {}
  arc() {}
  arcTo() {}
  rect() {}
  clip() {}
}

HTMLCanvasElement.prototype.getContext = function () {
  return new MockCanvasRenderingContext2D() as unknown as CanvasRenderingContext2D;
} as unknown as typeof HTMLCanvasElement.prototype.getContext;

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

// Node >= 22 ships an experimental `localStorage` global that evaluates to
// `undefined` unless Node is started with `--localstorage-file`, and it
// shadows the jsdom implementation vitest would otherwise expose. Install an
// in-memory stand-in so storage-backed services keep working in tests
// regardless of the local Node version. No-op where jsdom's localStorage is
// already available (e.g. CI on Node 20).
if (globalThis.localStorage === undefined) {
  const store = new Map<string, string>();
  const memoryLocalStorage: Storage = {
    get length() {
      return store.size;
    },
    clear: () => {
      store.clear();
    },
    getItem: (key: string) => (store.has(key) ? store.get(key)! : null),
    key: (index: number) => Array.from(store.keys())[index] ?? null,
    removeItem: (key: string) => {
      store.delete(key);
    },
    setItem: (key: string, value: string) => {
      store.set(key, String(value));
    },
  };
  Object.defineProperty(globalThis, 'localStorage', {
    value: memoryLocalStorage,
    configurable: true,
    writable: true,
  });
}

// jsdom has no PointerEvent; browsers do. The old editor's `pepjs` import used to define it for these tests.
if (typeof globalThis.PointerEvent === 'undefined') {
  class MockPointerEvent extends MouseEvent {
    pointerId: number;
    pointerType: string;
    isPrimary: boolean;

    constructor(type: string, params: PointerEventInit = {}) {
      super(type, params);
      this.pointerId = params.pointerId ?? 0;
      this.pointerType = params.pointerType ?? '';
      this.isPrimary = params.isPrimary ?? false;
    }
  }
  globalThis.PointerEvent = MockPointerEvent as unknown as typeof PointerEvent;
}

// jsdom has no CSS.escape; browsers do.
if (!globalThis.CSS?.escape) {
  (globalThis as unknown as { CSS: unknown }).CSS = {
    ...globalThis.CSS,
    escape: (value: string) =>
      value.replace(/[\n\r\f]/g, (char) => `\${char.charCodeAt(0).toString(16)} `).replace(/["\'\]]/g, '\$&'),
  };
}

// jsdom does not know which device moved the focus and never matches :focus-visible; tests focus like a keyboard user.
const nativeMatches = Element.prototype.matches;
Element.prototype.matches = function (this: Element, selector: string) {
  return selector === ':focus-visible' || nativeMatches.call(this, selector);
} as typeof Element.prototype.matches;

// Radix FocusScope dispatches its unmount event from a 0 ms timer. When a file's last dialog unmounts in
// cleanup, that timer could fire after the jsdom environment was torn down ("parameter 1 is not of type
// 'Event'"). Give it one macrotask while jsdom is still alive.
afterAll(() => new Promise<void>((resolve) => setTimeout(resolve, 0)));

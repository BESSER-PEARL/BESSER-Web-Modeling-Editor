// Must stay first: it repairs globalThis.localStorage before any import that
// reads storage while loading (see storage-shim.ts).
import './storage-shim';

import '@testing-library/jest-dom';
import { afterAll } from 'vitest';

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

// jsdom has no CSS.escape; browsers do.
if (!globalThis.CSS?.escape) {
  (globalThis as unknown as { CSS: unknown }).CSS = {
    ...globalThis.CSS,
    escape: (value: string) =>
      value.replace(/[\n\r\f]/g, (char) => `\${char.charCodeAt(0).toString(16)} `).replace(/["\'\]]/g, '\$&'),
  };
}

// Radix FocusScope dispatches a CustomEvent from a 0 ms timer on unmount; under
// load it fired after jsdom was torn down ("parameter 1 is not of type 'Event'").
// Let pending 0 ms timers run while the file's environment is still alive.
afterAll(() => new Promise<void>((resolve) => setTimeout(resolve, 0)));

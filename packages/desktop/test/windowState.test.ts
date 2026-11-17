import { describe, expect, it } from 'vitest';

import { DEFAULT_SIZE, MIN_SIZE, restoreBounds } from '../src/window/windowState';

const primary = { x: 0, y: 0, width: 1920, height: 1080 };
const second = { x: 1920, y: 0, width: 1280, height: 1024 };

describe('restoreBounds', () => {
  it('uses the default size without saved state', () => {
    expect(restoreBounds(undefined, [primary])).toEqual(DEFAULT_SIZE);
  });

  it('keeps a window that is on screen', () => {
    expect(restoreBounds({ bounds: { x: 100, y: 50, width: 1200, height: 800 } }, [primary])).toEqual({
      x: 100,
      y: 50,
      width: 1200,
      height: 800,
    });
  });

  it('drops the position of a window on a monitor that is gone', () => {
    const restored = restoreBounds({ bounds: { x: 2000, y: 10, width: 1000, height: 700 } }, [primary]);
    expect(restored).toEqual({ width: 1000, height: 700 });
  });

  it('shrinks and pulls back a window larger than its display', () => {
    const restored = restoreBounds({ bounds: { x: 1900, y: -20, width: 3000, height: 2000 } }, [primary, second]);
    expect(restored).toEqual({ x: 1920, y: 0, width: 1280, height: 1024 });
  });

  it('never goes below the minimum size', () => {
    const restored = restoreBounds({ bounds: { x: 0, y: 0, width: 10, height: 10 } }, [primary]);
    expect(restored.width).toBe(MIN_SIZE.width);
    expect(restored.height).toBe(MIN_SIZE.height);
  });
});

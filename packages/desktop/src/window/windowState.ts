/** Main window size/position, persisted in `userData/window-state.json`. */
import fs from 'node:fs';
import path from 'node:path';

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface WindowState {
  bounds?: Rect;
  isMaximized?: boolean;
  isFullScreen?: boolean;
}

export const DEFAULT_SIZE = { width: 1440, height: 900 };
export const MIN_SIZE = { width: 900, height: 600 };

const isNum = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);

/** How much of `a` lies inside `b`, in square pixels. */
function overlap(a: Rect, b: Rect): number {
  const w = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
  return w > 0 && h > 0 ? w * h : 0;
}

/**
 * Validate saved bounds against the current displays' work areas: drop positions that are no
 * longer on any screen (a monitor was unplugged), shrink windows bigger than the screen they
 * are on, and fall back to a centred default size.
 */
export function restoreBounds(saved: unknown, workAreas: Rect[]): Partial<Rect> & { width: number; height: number } {
  const state = (saved && typeof saved === 'object' ? saved : {}) as WindowState;
  const b = state.bounds;
  const primary = workAreas[0];
  const fitSize = (area: Rect | undefined, width: number, height: number) => ({
    width: Math.max(MIN_SIZE.width, Math.min(width, area?.width ?? width)),
    height: Math.max(MIN_SIZE.height, Math.min(height, area?.height ?? height)),
  });

  if (!b || !isNum(b.x) || !isNum(b.y) || !isNum(b.width) || !isNum(b.height) || b.width <= 0 || b.height <= 0) {
    return fitSize(primary, DEFAULT_SIZE.width, DEFAULT_SIZE.height);
  }
  // The display holding most of the window; a quarter of it (or a 400x300 patch, for windows
  // larger than the screen) must be visible, or the position is dropped.
  let best: Rect | undefined;
  let bestOverlap = 0;
  for (const area of workAreas) {
    const o = overlap(b, area);
    if (o > bestOverlap) {
      bestOverlap = o;
      best = area;
    }
  }
  if (!best || bestOverlap < Math.min((b.width * b.height) / 4, 400 * 300)) {
    return fitSize(primary, b.width, b.height);
  }
  const size = fitSize(best, b.width, b.height);
  const x = Math.min(Math.max(b.x, best.x), best.x + best.width - size.width);
  const y = Math.min(Math.max(b.y, best.y), best.y + best.height - size.height);
  return { x, y, ...size };
}

export function readWindowState(file: string): WindowState {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8')) as WindowState;
  } catch {
    return {};
  }
}

export function writeWindowState(file: string, state: WindowState): void {
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify(state), 'utf8');
  } catch {
    // Losing the window position is not worth an error dialog.
  }
}

import { afterEach, describe, expect, it } from 'vitest';

import { composite, parseComputedColor, themeColor } from '../themeColor';

afterEach(() => {
  document.documentElement.removeAttribute('style');
});

describe('themeColor (GUI navigation map)', () => {
  it('parses the forms browsers compute', () => {
    expect(parseComputedColor('rgb(29, 107, 122)')).toEqual([29, 107, 122, 1]);
    expect(parseComputedColor('rgba(255, 255, 255, 0.08)')).toEqual([255, 255, 255, 0.08]);
    expect(parseComputedColor('rgb(255 255 255 / 8%)')).toEqual([255, 255, 255, 0.08]);
    expect(parseComputedColor('color(srgb 1 0 0.5)')).toEqual([255, 0, 128, 1]);
    expect(parseComputedColor('hsl(10 20% 30%)')).toBeNull();
  });

  it('composites a translucent colour over its surface', () => {
    expect(composite([255, 255, 255, 0.08], [17, 17, 17, 1])).toEqual([36, 36, 36, 1]);
  });

  it('resolves full-colour tokens (no more grey fallback)', () => {
    document.documentElement.style.setProperty('--brand', '#1d6b7a');
    document.documentElement.style.setProperty('--card', '#111111');
    document.documentElement.style.setProperty('--border', 'rgba(255, 255, 255, 0.08)');
    expect(themeColor('--brand')).toBe('rgb(29, 107, 122)');
    expect(themeColor('--border', { over: '--card' })).toBe('rgb(36, 36, 36)');
    expect(themeColor('--does-not-exist', { fallback: '#123456' })).toMatch(/^rgb\(|#123456/);
  });
});

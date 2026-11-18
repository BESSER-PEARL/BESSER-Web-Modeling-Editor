/**
 * A theme colour token (`--foreground`, `--border`, …) as an opaque `rgb(r, g, b)` Cytoscape can
 * parse. The tokens are full CSS colours now (hex, `rgb(… / a%)`, `hsl(…)`, `color-mix(…)`), not the
 * bare HSL triples an earlier helper expected, which made every colour fall back to grey.
 *
 * The browser resolves the token (a probe element's computed `color`); a translucent colour is
 * composited over `over` (the surface it sits on), since Cytoscape ignores alpha in colours.
 * `color(srgb …)` results (from `color-mix`) are read too.
 */
type Rgba = [number, number, number, number];

const clamp = (v: number) => Math.max(0, Math.min(255, Math.round(v)));

/** `rgb(a, b, c)`, `rgba(a, b, c, d)`, `rgb(a b c / d)`, `color(srgb a b c / d)` → RGBA, else null. */
export function parseComputedColor(value: string): Rgba | null {
  const text = value.trim();
  let m = /^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)(?:\s*[,/]\s*([\d.]+)(%)?)?\s*\)$/i.exec(text);
  if (m) {
    const alpha = m[4] === undefined ? 1 : Number(m[4]) / (m[5] ? 100 : 1);
    return [clamp(Number(m[1])), clamp(Number(m[2])), clamp(Number(m[3])), alpha];
  }
  m = /^color\(\s*srgb\s+([\d.]+)\s+([\d.]+)\s+([\d.]+)(?:\s*\/\s*([\d.]+)(%)?)?\s*\)$/i.exec(text);
  if (m) {
    const alpha = m[4] === undefined ? 1 : Number(m[4]) / (m[5] ? 100 : 1);
    return [clamp(Number(m[1]) * 255), clamp(Number(m[2]) * 255), clamp(Number(m[3]) * 255), alpha];
  }
  return null;
}

/** A token's raw text when it is already a literal colour (`#rgb`, `#rrggbb`, `rgb(…)`). */
export function parseLiteralColor(value: string): Rgba | null {
  const text = value.trim();
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(text);
  if (hex) {
    const h = hex[1].length === 3 ? [...hex[1]].map((c) => c + c).join('') : hex[1];
    return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16), 1];
  }
  return parseComputedColor(text);
}

/** `top` painted over the opaque `bottom`. */
export const composite = (top: Rgba, bottom: Rgba): Rgba => [
  clamp(top[0] * top[3] + bottom[0] * (1 - top[3])),
  clamp(top[1] * top[3] + bottom[1] * (1 - top[3])),
  clamp(top[2] * top[3] + bottom[2] * (1 - top[3])),
  1,
];

function resolveToken(name: string, root: Element): Rgba | null {
  const probe = document.createElement('span');
  probe.style.display = 'none';
  probe.style.color = `var(${name})`;
  root.appendChild(probe);
  try {
    const computed = parseComputedColor(getComputedStyle(probe).color);
    if (computed) return computed;
  } finally {
    probe.remove();
  }
  // No CSS variable resolution (e.g. jsdom): a token that is a literal colour still works.
  return parseLiteralColor(getComputedStyle(document.documentElement).getPropertyValue(name));
}

/**
 * The token as `rgb(r, g, b)`: translucent colours composited over `over` (default
 * `--background`), `fallback` when the browser cannot resolve it.
 */
export function themeColor(name: string, options: { over?: string; fallback?: string } = {}): string {
  const root = document.body ?? document.documentElement;
  const color = resolveToken(name, root);
  if (!color) return options.fallback ?? '#888888';
  let rgba = color;
  if (rgba[3] < 1) {
    const base = resolveToken(options.over ?? '--background', root);
    rgba = composite(rgba, base && base[3] === 1 ? base : [255, 255, 255, 1]);
  }
  return `rgb(${rgba[0]}, ${rgba[1]}, ${rgba[2]})`;
}

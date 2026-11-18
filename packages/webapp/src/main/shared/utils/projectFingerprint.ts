import type { BesserProject } from '../types/project';

/** Keys that change without the user changing the project (timestamps, where they are). */
const VOLATILE_KEYS = new Set(['lastUpdate', 'lastModified', 'updatedAt', 'exportedAt']);

/** JSON with sorted keys and without volatile ones, so equal content gives equal text. */
function canonical(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value) ?? 'null';
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([key, v]) => !VOLATILE_KEYS.has(key) && v !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return `{${entries.map(([key, v]) => `${JSON.stringify(key)}:${canonical(v)}`).join(',')}}`;
}

/** Two 32-bit FNV-1a hashes (different offsets) as 16 hex characters. */
function hash64(text: string): string {
  let a = 0x811c9dc5;
  let b = 0xcbf29ce4;
  for (let i = 0; i < text.length; i += 1) {
    const c = text.charCodeAt(i);
    a = Math.imul(a ^ c, 0x01000193) >>> 0;
    b = Math.imul(b ^ c, 0x01000193 + 2) >>> 0;
  }
  return a.toString(16).padStart(8, '0') + b.toString(16).padStart(8, '0');
}

/**
 * A fingerprint of what a project file holds: the project's name, description, diagrams and
 * settings, not which diagram is open or when something was touched. The desktop app compares
 * it with the one recorded when the file was last saved or opened (save before quit).
 */
export function projectFingerprint(project: BesserProject): string {
  const { name, description, diagrams, settings } = project;
  return hash64(canonical({ name, description, diagrams, settings }));
}

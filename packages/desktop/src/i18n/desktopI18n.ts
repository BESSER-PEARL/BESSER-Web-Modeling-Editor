/**
 * Translations of the desktop app's own windows (Settings, About, splash) and dialogs, from
 * `packages/i18n/<locale>/desktop.json`: the same six languages as the webapp, English as the
 * source and the fallback. The app follows the language chosen in the editor (the editor tells
 * the main process, `setLanguage`); before that, the system's.
 */
import en from '../../../i18n/en/desktop.json';
import de from '../../../i18n/de/desktop.json';
import fr from '../../../i18n/fr/desktop.json';
import es from '../../../i18n/es/desktop.json';
import ca from '../../../i18n/ca/desktop.json';
import lb from '../../../i18n/lb/desktop.json';
import type { DesktopText } from '../shared/contract';

export const DESKTOP_LANGUAGES = ['en', 'lb', 'de', 'fr', 'es', 'ca'] as const;
export type DesktopLanguage = (typeof DESKTOP_LANGUAGES)[number];

type Tree = { [key: string]: string | Tree };
const BUNDLES: Record<DesktopLanguage, Tree> = { en, lb, de, fr, es, ca };

export const isDesktopLanguage = (value: unknown): value is DesktopLanguage =>
  typeof value === 'string' && (DESKTOP_LANGUAGES as readonly string[]).includes(value);

/** The setting when it is a supported language, else the system locale's language, else English. */
export function resolveLanguage(setting: string | undefined, systemLocale: string | undefined): DesktopLanguage {
  if (isDesktopLanguage(setting)) return setting;
  const base = (systemLocale ?? '').toLowerCase().split(/[-_]/)[0];
  return isDesktopLanguage(base) ? base : 'en';
}

function flatten(tree: Tree, prefix = '', out: Record<string, string> = {}): Record<string, string> {
  for (const [key, value] of Object.entries(tree)) {
    const full = prefix ? `${prefix}.${key}` : key;
    if (typeof value === 'string') out[full] = value;
    else flatten(value, full, out);
  }
  return out;
}

const cache = new Map<DesktopLanguage, Record<string, string>>();

/** Every string of a language, English where it has none, as `dotted.key → text`. */
export function desktopStrings(language: DesktopLanguage): Record<string, string> {
  let strings = cache.get(language);
  if (!strings) {
    strings = { ...flatten(BUNDLES.en), ...flatten(BUNDLES[language]) };
    cache.set(language, strings);
  }
  return strings;
}

/** `{{name}}` placeholders filled from `vars`. */
export function interpolate(text: string, vars: Record<string, string | number> = {}): string {
  return text.replace(/\{\{(\w+)\}\}/g, (match, name: string) => (name in vars ? String(vars[name]) : match));
}

export function translate(language: DesktopLanguage, key: string, vars?: Record<string, string | number>): string {
  return interpolate(desktopStrings(language)[key] ?? key, vars);
}

/** A `DesktopText` in `language`; a placeholder whose value is `{ key }` gets that key's text. */
export function localize(language: DesktopLanguage, text: DesktopText): string {
  const vars: Record<string, string | number> = {};
  for (const [name, value] of Object.entries(text.vars ?? {})) {
    vars[name] = typeof value === 'object' && value !== null ? translate(language, value.key) : value;
  }
  return translate(language, text.key, vars);
}

/** English: what the logs and the plain `message` fields hold. */
export const english = (text: DesktopText): string => localize('en', text);

import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import LanguageDetector from 'i18next-browser-languagedetector';
import resourcesToBackend from 'i18next-resources-to-backend';
import { loadLocale } from '@besser/wme';

import { DEFAULT_LANGUAGE, SUPPORTED_LANGUAGE_CODES, toEditorLocale } from './languages';
import { localStorageLanguage } from '../constants/constant';

import en from '@besser/i18n/en/webapp.json';

/**
 * One chunk per language (a bare package path cannot be a dynamic import
 * template). Keep in step with SUPPORTED_LANGUAGES; a test checks it.
 */
export const WEBAPP_BUNDLES: Record<string, () => Promise<unknown>> = {
  en: () => import('@besser/i18n/en/webapp.json'),
  lb: () => import('@besser/i18n/lb/webapp.json'),
  de: () => import('@besser/i18n/de/webapp.json'),
  fr: () => import('@besser/i18n/fr/webapp.json'),
  es: () => import('@besser/i18n/es/webapp.json'),
  ca: () => import('@besser/i18n/ca/webapp.json'),
};

i18n.on('languageChanged', (language) => document.documentElement.setAttribute('lang', language));

/**
 * react-i18next initialisation for the webapp shell (everything outside the
 * diagramming canvas). The editor engine keeps its own lightweight i18n; the
 * two are kept in sync by `BesserEditorComponent` reacting to `languageChanged`.
 *
 * English is the source of truth and the fallback: any key missing from another
 * locale renders the English string, so partial translations never break the UI.
 *
 * Only English is bundled. Every other language is its own chunk, fetched
 * together with the editor engine's labels when it becomes active. i18next
 * emits `languageChanged` only after that load, so a switch never shows
 * untranslated keys. `i18nReady` resolves once the detected language is loaded.
 * The page's `lang` follows the language, for screen readers and the browser's own text handling.
 */
export const i18nReady = i18n
  .use(
    resourcesToBackend(async (language: string) => {
      const loadWebapp = WEBAPP_BUNDLES[language];
      if (!loadWebapp) throw new Error(`No webapp translations for "${language}"`);
      const [webapp] = await Promise.all([loadWebapp(), loadLocale(toEditorLocale(language))]);
      return webapp;
    }),
  )
  .use(LanguageDetector)
  .use(initReactI18next)
  .init({
    resources: { en: { translation: en } },
    partialBundledLanguages: true, // bundled English + backend for the rest
    fallbackLng: DEFAULT_LANGUAGE,
    supportedLngs: SUPPORTED_LANGUAGE_CODES,
    nonExplicitSupportedLngs: true, // 'de-DE' -> 'de'
    load: 'languageOnly',
    returnEmptyString: false, // empty value falls back to English
    interpolation: {
      escapeValue: false, // React already escapes
    },
    detection: {
      order: ['localStorage', 'navigator', 'htmlTag'],
      lookupLocalStorage: localStorageLanguage,
      caches: ['localStorage'],
    },
  });

export default i18n;

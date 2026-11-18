import { LocalStorageRepository } from '../services/storage/local-storage-repository';
import { getDesktopApi } from '../types/desktop';

const THEMES = new Set(['light', 'dark']);

/**
 * Switch the page theme. The colours live in one place, the tokens in
 * `styles.css`, whose `[data-theme='dark']` block redefines them (the diagram
 * library's --besser-* tokens included); this only flips the flags it keys on.
 */
export const setTheme = (theming: string) => {
  if (!THEMES.has(theming)) {
    return;
  }
  const root = document.documentElement;

  // Keep DOM theme flags in sync for CSS selectors and Tailwind dark variants.
  root.setAttribute('data-theme', theming);
  root.classList.toggle('dark', theming === 'dark');
  // Browser chrome (mobile address bar) follows the app background.
  document
    .querySelector('meta[name="theme-color"]')
    ?.setAttribute('content', theming === 'dark' ? '#000000' : '#ffffff');
};

/**
 * The desktop app's own windows (Settings, About, splash) follow the theme the user chose here;
 * until they choose one, those windows keep the OS's scheme. Nothing in a browser.
 */
export const tellDesktopTheme = (theming: string | null | undefined) => {
  if (theming === 'light' || theming === 'dark') getDesktopApi()?.setTheme?.(theming);
};

/** At start: the theme the user chose earlier, if any (the app also remembers it itself). */
export const syncDesktopTheme = () => tellDesktopTheme(LocalStorageRepository.getUserThemePreference());

export const toggleTheme = () => {
  let themePreference = LocalStorageRepository.getUserThemePreference();
  // if (!themePreference) themePreference = LocalStorageRepository.getSystemThemePreference();
  if (!themePreference) themePreference = 'light';

  switch (themePreference) {
    case 'dark':
      setTheme('light');
      LocalStorageRepository.setUserThemePreference('light');
      tellDesktopTheme('light');
      break;

    default:
      setTheme('dark');
      LocalStorageRepository.setUserThemePreference('dark');
      tellDesktopTheme('dark');
      break;
  }
};

export const isDarkThemeEnabled = (): boolean => {
  const preferred = LocalStorageRepository.getUserThemePreference();
  const fallback = LocalStorageRepository.getSystemThemePreference();
  return (preferred || fallback || 'light') === 'dark';
};

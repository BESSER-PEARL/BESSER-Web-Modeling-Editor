import { LocalStorageRepository } from '../services/storage/local-storage-repository';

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
    ?.setAttribute('content', theming === 'dark' ? '#0d1017' : '#f9f9f5');
};

export const toggleTheme = () => {
  let themePreference = LocalStorageRepository.getUserThemePreference();
  // if (!themePreference) themePreference = LocalStorageRepository.getSystemThemePreference();
  if (!themePreference) themePreference = 'light';

  switch (themePreference) {
    case 'dark':
      setTheme('light');
      LocalStorageRepository.setUserThemePreference('light');
      break;

    default:
      setTheme('dark');
      LocalStorageRepository.setUserThemePreference('dark');
      break;
  }
};

export const isDarkThemeEnabled = (): boolean => {
  const preferred = LocalStorageRepository.getUserThemePreference();
  const fallback = LocalStorageRepository.getSystemThemePreference();
  return (preferred || fallback || 'light') === 'dark';
};

import { LocalStorageRepository } from '../services/storage/local-storage-repository';

/** The colours live in styles.css, whose `[data-theme='dark']` block redefines the tokens; this only sets the flags. */
export const setTheme = (theming: string) => {
  if (theming !== 'light' && theming !== 'dark') {
    return;
  }
  const root = document.documentElement;

  // Keep DOM theme flags in sync for CSS selectors and Tailwind dark variants.
  root.setAttribute('data-theme', theming);
  root.classList.toggle('dark', theming === 'dark');
  // Browser chrome (mobile address bar) follows the app background.
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', theming === 'dark' ? '#000000' : '#ffffff');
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

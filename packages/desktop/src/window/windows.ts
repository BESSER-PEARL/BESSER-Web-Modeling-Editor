/** BrowserWindow factories and the navigation guards every window gets. */
import { BrowserWindow, nativeTheme, screen, shell, type WebContents } from 'electron';

import { DESKTOP_PAGES_ORIGIN } from '../shared/contract';
import { isInternalUrl, isSafeExternalUrl } from './security';
import { MIN_SIZE, readWindowState, restoreBounds, writeWindowState, type WindowState } from './windowState';

/** The window colour before the page paints: the webapp's light / dark page background. */
const windowBackground = (): string => (nativeTheme.shouldUseDarkColors ? '#0a0a0a' : '#ffffff');

export interface WindowPaths {
  preload: string;
  pagesPreload: string;
  icon?: string;
}

/**
 * Lock a window to its own origins: in-page navigation elsewhere is cancelled, and web links
 * (target=_blank, window.open, plain navigations) open in the system browser instead.
 */
export function guardNavigation(contents: WebContents, allowedOrigins: () => string[], log: (m: string) => void): void {
  contents.setWindowOpenHandler(({ url }) => {
    if (isSafeExternalUrl(url)) void shell.openExternal(url);
    else log(`Blocked window.open to ${url}`);
    return { action: 'deny' };
  });
  const onNavigate = (event: Electron.Event, url: string) => {
    if (isInternalUrl(url, allowedOrigins())) return;
    event.preventDefault();
    if (isSafeExternalUrl(url)) void shell.openExternal(url);
    else log(`Blocked navigation to ${url}`);
  };
  contents.on('will-navigate', onNavigate);
  contents.on('will-redirect', onNavigate);
  // No <webview> tags.
  contents.on('will-attach-webview', (event) => event.preventDefault());
}

const secureWebPreferences = (preload: string): Electron.WebPreferences => ({
  preload,
  contextIsolation: true,
  nodeIntegration: false,
  nodeIntegrationInWorker: false,
  nodeIntegrationInSubFrames: false,
  sandbox: true,
  webSecurity: true,
  allowRunningInsecureContent: false,
  webviewTag: false,
  spellcheck: true,
  navigateOnDragDrop: false,
});

export function createMainWindow(
  paths: WindowPaths,
  stateFile: string,
  allowedOrigins: () => string[],
  log: (m: string) => void,
): BrowserWindow {
  const saved = readWindowState(stateFile);
  const bounds = restoreBounds(
    saved,
    screen.getAllDisplays().map((d) => d.workArea),
  );
  const win = new BrowserWindow({
    ...bounds,
    minWidth: MIN_SIZE.width,
    minHeight: MIN_SIZE.height,
    show: false,
    title: 'BESSER',
    backgroundColor: windowBackground(),
    icon: paths.icon,
    webPreferences: secureWebPreferences(paths.preload),
  });
  if (saved.isMaximized) win.maximize();
  if (saved.isFullScreen) win.setFullScreen(true);
  guardNavigation(win.webContents, allowedOrigins, log);

  let saveTimer: NodeJS.Timeout | null = null;
  const save = () => {
    if (win.isDestroyed()) return;
    const state: WindowState = {
      bounds: win.isMaximized() || win.isFullScreen() ? (saved.bounds ?? win.getNormalBounds()) : win.getBounds(),
      isMaximized: win.isMaximized(),
      isFullScreen: win.isFullScreen(),
    };
    if (!win.isMaximized() && !win.isFullScreen()) saved.bounds = state.bounds;
    writeWindowState(stateFile, state);
  };
  const debouncedSave = () => {
    if (saveTimer) clearTimeout(saveTimer);
    saveTimer = setTimeout(save, 400);
  };
  win.on('resize', debouncedSave);
  win.on('move', debouncedSave);
  win.on('close', () => {
    if (saveTimer) clearTimeout(saveTimer);
    save();
  });
  win.once('ready-to-show', () => win.show());
  return win;
}

/** A small fixed window for one of the desktop's own pages (settings, about). */
export function createPageWindow(
  page: 'settings.html' | 'about.html',
  paths: WindowPaths,
  parent: BrowserWindow | null,
  log: (m: string) => void,
  size: { width: number; height: number },
  title: string,
): BrowserWindow {
  const win = new BrowserWindow({
    ...size,
    resizable: page === 'settings.html',
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    parent: parent ?? undefined,
    show: false,
    title,
    backgroundColor: windowBackground(),
    icon: paths.icon,
    autoHideMenuBar: true,
    webPreferences: secureWebPreferences(paths.pagesPreload),
  });
  win.setMenuBarVisibility(false);
  guardNavigation(win.webContents, () => [DESKTOP_PAGES_ORIGIN], log);
  win.once('ready-to-show', () => win.show());
  void win.loadURL(`${DESKTOP_PAGES_ORIGIN}/${page}`);
  return win;
}

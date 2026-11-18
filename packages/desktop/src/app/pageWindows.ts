/**
 * The desktop's own small windows: Settings and About (one of each, focused when asked again).
 * The splash is not one of them: it is a page the editor window shows while the services start.
 */
import type { BrowserWindow } from 'electron';

import { createPageWindow, type WindowPaths } from '../window/windows';

export interface PageWindowsOptions {
  paths: WindowPaths;
  productName: string;
  mainWindow: () => BrowserWindow | null;
  log: (message: string) => void;
}

export class PageWindows {
  private settingsWindow: BrowserWindow | null = null;
  private aboutWindow: BrowserWindow | null = null;

  constructor(private readonly options: PageWindowsOptions) {}

  openSettings(): void {
    if (this.settingsWindow && !this.settingsWindow.isDestroyed()) {
      this.settingsWindow.focus();
      return;
    }
    this.settingsWindow = this.create('settings.html', { width: 680, height: 860 }, 'Settings');
    this.settingsWindow.on('closed', () => (this.settingsWindow = null));
  }

  showAbout(): void {
    if (this.aboutWindow && !this.aboutWindow.isDestroyed()) {
      this.aboutWindow.focus();
      return;
    }
    this.aboutWindow = this.create('about.html', { width: 440, height: 460 }, `About ${this.options.productName}`);
    this.aboutWindow.on('closed', () => (this.aboutWindow = null));
  }

  /** Reload the open pages, e.g. to re-render them in a new language. */
  reloadAll(): void {
    for (const win of [this.settingsWindow, this.aboutWindow]) if (win && !win.isDestroyed()) win.webContents.reload();
  }

  private create(
    page: 'settings.html' | 'about.html',
    size: { width: number; height: number },
    title: string,
  ): BrowserWindow {
    return createPageWindow(page, this.options.paths, this.options.mainWindow(), this.options.log, size, title);
  }
}

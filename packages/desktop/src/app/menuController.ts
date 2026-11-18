/** The application menu (rebuilt when the recent files change) and Help › Check for Updates. */
import { app, dialog, Menu, shell, type BrowserWindow } from 'electron';

import { buildMenuTemplate } from '../menu/appMenu';
import type { SettingsStore } from '../settings/settings';
import { DOCS_URL, EDITOR_DOCS_URL, ISSUES_URL, REPO_URL } from '../shared/defaults';
import { IPC, type MenuCommand } from '../shared/contract';
import type { Updater } from '../updates/updates';
import { isSafeExternalUrl } from '../window/security';

export interface MenuControllerOptions {
  productName: string;
  isDev: boolean;
  logsDir: string;
  settings: SettingsStore;
  mainWindow: () => BrowserWindow | null;
  updater: () => Updater;
  openProject: () => void;
  openRecent: (file: string) => void;
  openSettings: () => void;
  showAbout: () => void;
  restartBackend: () => void;
  t: (key: string, vars?: Record<string, string | number>) => string;
}

export class MenuController {
  constructor(private readonly options: MenuControllerOptions) {}

  build(): void {
    const o = this.options;
    const template = buildMenuTemplate(
      {
        appName: o.productName,
        platform: process.platform,
        isDev: o.isDev,
        recentFiles: o.settings.get().recentFiles,
      },
      {
        sendCommand: (command) => this.sendCommand(command),
        openProject: o.openProject,
        openRecent: o.openRecent,
        clearRecent: () => {
          o.settings.update({ recentFiles: [] });
          app.clearRecentDocuments();
          this.build();
        },
        openSettings: o.openSettings,
        showAbout: o.showAbout,
        openLogsFolder: () => void shell.openPath(o.logsDir),
        openExternal: (url) => {
          if (isSafeExternalUrl(url)) void shell.openExternal(url);
        },
        checkForUpdates: () => void this.checkForUpdatesInteractive(),
        restartBackend: o.restartBackend,
      },
      { docs: DOCS_URL, editorDocs: EDITOR_DOCS_URL, issues: ISSUES_URL, repo: REPO_URL },
    );
    Menu.setApplicationMenu(Menu.buildFromTemplate(template));
  }

  private sendCommand(command: MenuCommand): void {
    this.options.mainWindow()?.webContents.send(IPC.menuCommand, command);
  }

  private async checkForUpdatesInteractive(): Promise<void> {
    const { t } = this.options;
    const result = await this.options.updater().check(true);
    const message =
      result.status === 'disabled'
        ? result.reason
        : result.status === 'available'
          ? t('dialogs.updates.available', { version: result.version })
          : result.status === 'up-to-date'
            ? t('dialogs.updates.upToDate', { version: app.getVersion() })
            : result.status === 'no-release'
              ? t('dialogs.updates.noRelease', { version: app.getVersion() })
              : t('dialogs.updates.failed', { error: result.message });
    const options = { type: 'info' as const, title: t('dialogs.updates.title'), message, buttons: ['OK'] };
    const win = this.options.mainWindow();
    if (win) await dialog.showMessageBox(win, options);
    else await dialog.showMessageBox(options);
  }
}

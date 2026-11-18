/**
 * The native application menu. `buildMenuTemplate` is a pure function of the context and the
 * handlers, so the structure is unit-tested without Electron's Menu.
 */
import path from 'node:path';
import type { MenuItemConstructorOptions } from 'electron';

import type { MenuCommand } from '../shared/contract';

export interface MenuContext {
  appName: string;
  platform: NodeJS.Platform;
  isDev: boolean;
  recentFiles: string[];
}

export interface MenuHandlers {
  /** Forward a command to the webapp (new project, save, …). */
  sendCommand(command: MenuCommand): void;
  openProject(): void;
  openRecent(filePath: string): void;
  clearRecent(): void;
  openSettings(): void;
  showAbout(): void;
  openLogsFolder(): void;
  openExternal(url: string): void;
  checkForUpdates(): void;
  restartBackend(): void;
}

export interface MenuLinks {
  docs: string;
  editorDocs: string;
  issues: string;
  repo: string;
}

export function buildMenuTemplate(ctx: MenuContext, h: MenuHandlers, links: MenuLinks): MenuItemConstructorOptions[] {
  const isMac = ctx.platform === 'darwin';

  const recentItems: MenuItemConstructorOptions[] =
    ctx.recentFiles.length === 0
      ? [{ label: 'No Recent Projects', enabled: false }]
      : [
          ...ctx.recentFiles.map(
            (file): MenuItemConstructorOptions => ({
              label: path.basename(file),
              sublabel: file,
              toolTip: file,
              click: () => h.openRecent(file),
            }),
          ),
          { type: 'separator' },
          { label: 'Clear Recent Projects', click: () => h.clearRecent() },
        ];

  const settingsItem: MenuItemConstructorOptions = {
    label: 'Settings…',
    accelerator: 'CmdOrCtrl+,',
    click: () => h.openSettings(),
  };

  const appMenu: MenuItemConstructorOptions[] = isMac
    ? [
        {
          label: ctx.appName,
          submenu: [
            { label: `About ${ctx.appName}`, click: () => h.showAbout() },
            { label: 'Check for Updates…', click: () => h.checkForUpdates() },
            { type: 'separator' },
            settingsItem,
            { type: 'separator' },
            { role: 'services' },
            { type: 'separator' },
            { role: 'hide' },
            { role: 'hideOthers' },
            { role: 'unhide' },
            { type: 'separator' },
            { role: 'quit' },
          ],
        },
      ]
    : [];

  const fileMenu: MenuItemConstructorOptions = {
    label: 'File',
    submenu: [
      { label: 'New Project…', accelerator: 'CmdOrCtrl+N', click: () => h.sendCommand('new-project') },
      { label: 'Open Project…', accelerator: 'CmdOrCtrl+O', click: () => h.openProject() },
      { label: 'Open Recent', submenu: recentItems },
      { label: 'Project Hub…', accelerator: 'CmdOrCtrl+Shift+O', click: () => h.sendCommand('open-project-hub') },
      { type: 'separator' },
      { label: 'Save Project', accelerator: 'CmdOrCtrl+S', click: () => h.sendCommand('save-project') },
      { label: 'Save Project As…', accelerator: 'CmdOrCtrl+Shift+S', click: () => h.sendCommand('save-project-as') },
      { label: 'Export…', accelerator: 'CmdOrCtrl+E', click: () => h.sendCommand('export-project') },
      ...(isMac
        ? []
        : ([
            { type: 'separator' },
            settingsItem,
            { type: 'separator' },
            { role: 'quit' },
          ] as MenuItemConstructorOptions[])),
      ...(isMac ? ([{ type: 'separator' }, { role: 'close' }] as MenuItemConstructorOptions[]) : []),
    ],
  };

  const editMenu: MenuItemConstructorOptions = {
    label: 'Edit',
    submenu: [
      { role: 'undo' },
      { role: 'redo' },
      { type: 'separator' },
      { role: 'cut' },
      { role: 'copy' },
      { role: 'paste' },
      ...(isMac ? ([{ role: 'pasteAndMatchStyle' }] as MenuItemConstructorOptions[]) : []),
      { role: 'delete' },
      { role: 'selectAll' },
    ],
  };

  const viewMenu: MenuItemConstructorOptions = {
    label: 'View',
    submenu: [
      { role: 'reload' },
      ...(ctx.isDev ? ([{ role: 'forceReload' }, { role: 'toggleDevTools' }] as MenuItemConstructorOptions[]) : []),
      { type: 'separator' },
      { role: 'resetZoom' },
      { role: 'zoomIn' },
      { role: 'zoomOut' },
      { type: 'separator' },
      { role: 'togglefullscreen' },
    ],
  };

  const windowMenu: MenuItemConstructorOptions = {
    label: 'Window',
    submenu: isMac
      ? [{ role: 'minimize' }, { role: 'zoom' }, { type: 'separator' }, { role: 'front' }]
      : [{ role: 'minimize' }, { role: 'close' }],
  };

  const helpMenu: MenuItemConstructorOptions = {
    role: 'help',
    submenu: [
      { label: 'BESSER Documentation', click: () => h.openExternal(links.docs) },
      { label: 'Editor Documentation', click: () => h.openExternal(links.editorDocs) },
      { label: 'Report an Issue…', click: () => h.openExternal(links.issues) },
      { type: 'separator' },
      { label: 'Open Logs Folder', click: () => h.openLogsFolder() },
      { label: 'Restart Local Services', click: () => h.restartBackend() },
      ...(isMac
        ? []
        : ([
            { type: 'separator' },
            { label: 'Check for Updates…', click: () => h.checkForUpdates() },
            { label: `About ${ctx.appName}`, click: () => h.showAbout() },
          ] as MenuItemConstructorOptions[])),
    ],
  };

  return [...appMenu, fileMenu, editMenu, viewMenu, windowMenu, helpMenu];
}

/**
 * Every IPC handler of the main process. Each one checks where the call comes from: the editor
 * (`app://besser`, or the dev server), the desktop's own pages (`app://desktop`), or either.
 * Only the editor gets the local token.
 */
import { app, dialog, ipcMain, shell, type BrowserWindow, type IpcMainEvent, type IpcMainInvokeEvent } from 'electron';

import { withoutLocalToken } from '../backend/localToken';
import { localizeNotice } from '../backend/modes';
import type { SidecarManager } from '../backend/SidecarManager';
import type { BundledRuntime } from '../backend/bundledRuntime';
import type { EngineDetector } from '../engines/engineChoice';
import { signInAvailability } from '../github/githubAuthFlow';
import type { GitHubSignInWindow } from '../github/githubSignInWindow';
import { desktopStrings, isDesktopLanguage, type DesktopLanguage } from '../i18n/desktopI18n';
import { isLlmKeyProvider, type LlmKeyStore } from '../settings/keyStore';
import { DEFAULT_SETTINGS, needsBackendRestart, normalizeSettings, type SettingsStore } from '../settings/settings';
import type { Updater } from '../updates/updates';
import { allowedMainOrigins, isInternalUrl } from '../window/security';
import {
  DESKTOP_PAGES_ORIGIN,
  IPC,
  type AppTheme,
  type DesktopRuntime,
  type DesktopSettings,
  type ProjectFileAssociation,
  type RuntimeInfo,
  type SaveProjectRequest,
} from '../shared/contract';
import type { PageWindows } from './pageWindows';
import type { ProjectFileController } from './projectFileController';

/** What the handlers need from the app. */
export interface IpcHost {
  readonly devServerUrl: string | undefined;
  readonly logsDir: string;
  readonly iconPath: string | undefined;
  readonly settings: SettingsStore;
  readonly keyStore: LlmKeyStore;
  readonly engines: EngineDetector;
  readonly backend: SidecarManager;
  readonly bundled: BundledRuntime | null;
  readonly files: ProjectFileController;
  readonly pages: PageWindows;
  readonly githubSignIn: GitHubSignInWindow;
  readonly hasGitHubOAuthApp: boolean;
  readonly updater: Updater;
  runtime(): DesktopRuntime;
  runtimeInfo(): RuntimeInfo;
  mainWindow(): BrowserWindow | null;
  language(): DesktopLanguage;
  /** Make the app's own windows use this colour scheme (`nativeTheme.themeSource`). */
  applyTheme(theme: AppTheme): void;
  /** The editor window's page listens for opened files now. */
  editorReady(): void;
  restartBackend(): Promise<void>;
  useHostedAssistant(): Promise<void>;
  focus(): void;
  log(message: string): void;
}

type Sender = IpcMainEvent | IpcMainInvokeEvent;

export function registerIpc(host: IpcHost): void {
  const fromEditor = (event: Sender) =>
    isInternalUrl(event.senderFrame?.url ?? '', allowedMainOrigins(host.devServerUrl));
  const fromPages = (event: Sender) => isInternalUrl(event.senderFrame?.url ?? '', [DESKTOP_PAGES_ORIGIN]);
  const fromAny = (event: Sender) => fromEditor(event) || fromPages(event);

  const handle = <A extends unknown[], R>(
    channel: string,
    allowed: (event: IpcMainInvokeEvent) => boolean,
    fn: (...args: A) => R | Promise<R>,
  ) =>
    ipcMain.handle(channel, (event, ...args) => {
      if (!allowed(event)) throw new Error(`Blocked ${channel} from ${event.senderFrame?.url}`);
      return fn(...(args as A));
    });

  // --- the editor and the pages ------------------------------------------------------------
  ipcMain.on(IPC.runtimeSync, (event) => {
    // Only the editor gets the local token; the desktop pages never talk to a sidecar. The
    // assistant's notice comes in the app's language.
    const runtime = localizeNotice(host.runtime(), host.language());
    event.returnValue = fromEditor(event) ? runtime : fromPages(event) ? withoutLocalToken(runtime) : null;
  });
  ipcMain.on(IPC.rendererReady, (event) => {
    if (!fromEditor(event) || event.sender !== host.mainWindow()?.webContents) return;
    host.editorReady();
  });
  ipcMain.on(IPC.openSettings, (event) => {
    if (fromAny(event)) host.pages.openSettings();
  });
  ipcMain.on(IPC.setLanguage, (event, language: unknown) => {
    if (!fromEditor(event) || !isDesktopLanguage(language) || language === host.settings.get().language) return;
    host.settings.update({ language });
    // The desktop's own windows re-render in the new language.
    host.pages.reloadAll();
  });
  ipcMain.on(IPC.setTheme, (event, theme: unknown) => {
    // Only light/dark from the editor's toggle; `system` is the default until then.
    if (!fromEditor(event) || (theme !== 'light' && theme !== 'dark')) return;
    if (theme !== host.settings.get().theme) host.settings.update({ theme });
    host.applyTheme(theme);
  });
  ipcMain.on(IPC.useHostedAssistant, (event) => {
    if (fromAny(event)) void host.useHostedAssistant();
  });

  handle(IPC.getRuntimeInfo, fromAny, () => host.runtimeInfo());
  // The splash (editor preload, app://desktop page) and the Settings/About pages.
  handle(IPC.pageStrings, fromPages, () => ({ language: host.language(), strings: desktopStrings(host.language()) }));
  handle(IPC.getAppVersion, fromAny, () => app.getVersion());
  handle(IPC.getBackendStatus, fromAny, () => host.backend.getStatus());
  handle(IPC.checkForUpdates, fromAny, () => host.updater.check(true));

  // --- project files and GitHub (editor only) ----------------------------------------------
  handle(IPC.openProjectFile, fromEditor, () => host.files.openFromEditor());
  handle(IPC.githubSignIn, fromEditor, async () => {
    const runtime = host.runtime();
    const available = signInAvailability(runtime.activeBackend, host.hasGitHubOAuthApp);
    if (!available.ok) return { status: 'unavailable', reason: available.reason } as const;
    const result = await host.githubSignIn.run({
      backendUrl: runtime.backendUrl,
      localToken: runtime.activeBackend === 'local' ? runtime.localToken : undefined,
      parent: host.mainWindow(),
      icon: host.iconPath,
      title: 'Sign in with GitHub',
      log: (m) => host.log(m),
    });
    host.focus();
    return result;
  });
  handle(IPC.githubSignOut, fromEditor, async () => {
    await host.githubSignIn.forget();
    host.log('GitHub sign-out: the auth window forgot its GitHub sign-in.');
  });
  handle(IPC.associateProjectFile, fromEditor, (association: ProjectFileAssociation) =>
    host.files.associate(association),
  );
  handle(IPC.saveProjectFile, fromEditor, (request: SaveProjectRequest) => host.files.save(request));
  handle(IPC.revealInFolder, fromEditor, (filePath: unknown) => {
    const known = host.files.reveal(filePath);
    if (!known) return false;
    shell.showItemInFolder(known);
    return true;
  });

  // --- Settings (pages only) ---------------------------------------------------------------
  handle(IPC.settingsGet, fromPages, async () => ({
    settings: host.settings.get(),
    engines: await host.engines.statuses(),
    status: host.backend.getStatus(),
    logsDir: host.logsDir,
    defaults: normalizeSettings({}, DEFAULT_SETTINGS),
    llmKey: host.keyStore.info(),
    bundled: host.bundled
      ? {
          available: true,
          pythonVersion: host.bundled.pythonVersion,
          hasAgent: !!host.bundled.agent,
          dir: host.bundled.dir,
        }
      : { available: false },
  }));
  handle(IPC.settingsSetLlmKey, fromPages, async (provider: unknown, key: unknown) => {
    if (!isLlmKeyProvider(provider) || typeof key !== 'string') throw new Error('Invalid key request');
    const info = host.keyStore.set(provider, key);
    host.settings.update({ llmProvider: provider });
    host.log(`LLM key ${info.configured ? `set for ${provider} (${info.storage})` : 'cleared'}.`);
    if (host.runtime().activeAgent === 'local') void host.restartBackend();
    return info;
  });
  handle(IPC.settingsClearLlmKey, fromPages, async () => {
    const info = host.keyStore.clear();
    host.log('LLM key cleared.');
    if (host.runtime().activeAgent === 'local') void host.restartBackend();
    return info;
  });
  handle(IPC.settingsSave, fromPages, async (patch: Partial<DesktopSettings>) => {
    const before = host.settings.get();
    // recentFiles and projectFiles are managed by the app, the language and theme by the editor.
    const {
      recentFiles: _ignored,
      projectFiles: _files,
      language: _language,
      theme: _theme,
      ...rest
    } = (patch && typeof patch === 'object' ? patch : {}) as Partial<DesktopSettings>;
    const after = host.settings.update(rest);
    if (needsBackendRestart(before, after)) void host.restartBackend();
    return after;
  });
  handle(IPC.settingsPickPython, fromPages, async () => {
    const result = await dialog.showOpenDialog({
      title: 'Choose a Python interpreter with BESSER installed',
      properties: ['openFile', 'showHiddenFiles'],
    });
    return result.canceled ? null : (result.filePaths[0] ?? null);
  });
  handle(IPC.settingsPickCheckout, fromPages, async () => {
    const result = await dialog.showOpenDialog({
      title: 'Choose your BESSER checkout',
      properties: ['openDirectory', 'showHiddenFiles'],
    });
    return result.canceled ? null : (result.filePaths[0] ?? null);
  });
  handle(IPC.settingsRestartBackend, fromPages, () => host.restartBackend());
  handle(IPC.settingsCheckEngines, fromPages, async () => {
    const statuses = await host.engines.refresh();
    // The engine in use can answer now (e.g. the user just signed in): restart to clear the notice.
    const runtime = host.runtime();
    const inUse = statuses.find((s) => s.engine === runtime.assistantEngine);
    if (runtime.assistantNotice && inUse && (inUse.state === 'ready' || inUse.state === 'unknown')) {
      void host.restartBackend();
    }
    return statuses;
  });
  handle(IPC.settingsOpenLogs, fromPages, async () => {
    await shell.openPath(host.logsDir);
  });
}

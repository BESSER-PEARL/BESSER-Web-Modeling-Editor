/**
 * Main process of the BESSER desktop app.
 *
 *   Electron main ──spawns──▶ bundled python ─▶ BESSER backend   (127.0.0.1:<port>, /health)
 *        │                                  └▶ modeling agent (ws://127.0.0.1:<port>)
 *        │  app:// protocol (webapp build + desktop pages, with CSP)
 *        ▼
 *   BrowserWindow (sandboxed) ── preload: window.besserDesktop ──▶ webapp
 *
 * See packages/desktop/README.md for the full picture.
 */
import fs from 'node:fs';
import path from 'node:path';
import {
  app,
  BrowserWindow,
  dialog,
  ipcMain,
  Menu,
  session,
  shell,
  safeStorage,
  type IpcMainEvent,
  type IpcMainInvokeEvent,
} from 'electron';

import { SidecarManager } from './backend/SidecarManager';
import { findBundledRuntime, launcherPath, type BundledRuntime } from './backend/bundledRuntime';
import { resolveRuntime } from './backend/urls';
import { LlmKeyStore } from './settings/keyStore';
import { EngineDetector } from './engines/engineChoice';
import { homeDir } from './engines/cliEngines';
import { describeEngines, FEATURES } from './shared/features';
import { coalesced } from './backend/coalesce';
import { createLocalToken, withLocalToken, withoutLocalToken } from './backend/localToken';
import { GitHubSignInWindow } from './github/githubSignInWindow';
import { signInAvailability } from './github/githubAuthFlow';
import { localOAuthApp } from './github/oauthApp';
import { desktopStrings, isDesktopLanguage, resolveLanguage, translate } from './i18n/desktopI18n';
import { devOnlyEnv, ignoredDevEnv } from './shared/devEnv';
import { isLlmKeyProvider } from './settings/keyStore';
import {
  addRecentFile,
  needsBackendRestart,
  normalizeSettings,
  setProjectFile,
  SettingsStore,
  DEFAULT_SETTINGS,
} from './settings/settings';
import { buildUnsavedQuery, choiceOf, unsavedDialog, validUnsaved } from './files/unsavedChanges';
import { RotatingLog } from './logging/RotatingLog';
import { registerAppScheme, handleAppProtocol } from './protocol/appProtocol';
import { bridgeTargetsFor, installCorsBridge } from './protocol/corsBridge';
import { buildMenuTemplate } from './menu/appMenu';
import {
  PROJECT_FILE_FILTERS,
  projectFilesFromArgv,
  readProjectFile,
  suggestedFileName,
  withProjectExtension,
  writeProjectFile,
} from './files/projectFiles';
import { createUpdater, type Updater } from './updates/updates';
import {
  allowedMainOrigins,
  buildWebappCsp,
  DESKTOP_PAGES_CSP,
  isInternalUrl,
  isSafeExternalUrl,
  originOf,
} from './window/security';
import { createMainWindow, createPageWindow, type WindowPaths } from './window/windows';
import {
  APP_ORIGIN,
  DESKTOP_PAGES_ORIGIN,
  IPC,
  type BackendStatus,
  type DesktopRuntime,
  type DesktopSettings,
  type MenuCommand,
  type OpenedProjectFile,
  type ProjectFileAssociation,
  type RuntimeInfo,
  type SaveProjectRequest,
} from './shared/contract';
import {
  DOCS_URL,
  EDITOR_DOCS_URL,
  HOSTED_BACKEND_URL,
  HOSTED_EDITOR_ORIGIN,
  ISSUES_URL,
  REPO_URL,
} from './shared/defaults';

const PRODUCT_NAME = 'BESSER';
// Development only: a packaged app ignores it (shared/devEnv.ts).
const devServerUrl = devOnlyEnv(process.env, app.isPackaged, 'BESSER_DESKTOP_DEV_SERVER_URL');
const isDev = !app.isPackaged && !!devServerUrl;

// Keep dev and packaged data apart, and allow an override for tests/screenshots.
if (process.env.BESSER_DESKTOP_USER_DATA) app.setPath('userData', path.resolve(process.env.BESSER_DESKTOP_USER_DATA));
else if (isDev) app.setPath('userData', path.join(app.getPath('appData'), `${PRODUCT_NAME}-dev`));

app.setName(PRODUCT_NAME);
if (process.platform === 'win32') app.setAppUserModelId('org.besser-pearl.wme');

registerAppScheme();

// Files the OS asked us to open before the editor could take them.
const pendingFiles: string[] = [];
app.on('open-file', (event, filePath) => {
  event.preventDefault();
  if (appState) appState.openFile(filePath);
  else pendingFiles.push(filePath);
});

let appState: DesktopApp | null = null;

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  pendingFiles.push(...projectFilesFromArgv(process.argv.slice(1)));
  app.on('second-instance', (_event, argv, workingDirectory) => {
    appState?.focus();
    for (const file of projectFilesFromArgv(argv.slice(1), workingDirectory)) appState?.openFile(file);
  });
  app
    .whenReady()
    .then(() => {
      appState = new DesktopApp();
      return appState.start(pendingFiles.splice(0));
    })
    .catch((error) => {
      dialog.showErrorBox(
        'BESSER failed to start',
        error instanceof Error ? (error.stack ?? error.message) : String(error),
      );
      app.exit(1);
    });
}

class DesktopApp {
  private readonly userData = app.getPath('userData');
  readonly logsDir = path.join(this.userData, 'logs');
  private readonly settings = new SettingsStore(path.join(this.userData, 'settings.json'));
  private readonly mainLog = new RotatingLog(path.join(this.logsDir, 'main.log'));
  private readonly backendLog = new RotatingLog(path.join(this.logsDir, 'backend.log'));
  private readonly agentLog = new RotatingLog(path.join(this.logsDir, 'agent.log'));
  private readonly keyStore = new LlmKeyStore(path.join(this.userData, 'secrets.json'), safeStorage);
  private readonly appRoot = app.getAppPath();
  private readonly paths: WindowPaths = {
    preload: path.join(__dirname, 'preload.cjs'),
    pagesPreload: path.join(__dirname, 'pagesPreload.cjs'),
    icon: path.join(this.appRoot, 'build-resources', 'icons', '512x512.png'),
  };
  private readonly webappRoot =
    devOnlyEnv(process.env, app.isPackaged, 'BESSER_DESKTOP_WEBAPP_DIR') || path.join(this.appRoot, 'dist-webapp');
  private readonly pagesRoot = path.join(this.appRoot, 'static');

  private mainWindow: BrowserWindow | null = null;
  private settingsWindow: BrowserWindow | null = null;
  private aboutWindow: BrowserWindow | null = null;
  private runtime: DesktopRuntime = resolveRuntime({ mode: 'hosted' });
  private rendererReady = false;
  private readonly fileQueue: string[] = [];
  /** Paths this session opened or saved; the only ones `revealInFolder` will show. */
  private readonly knownPaths = new Set<string>();
  /** Set once the unsaved-files question was answered for this quit (or close of the window). */
  private unsavedChecked = false;
  private unsavedRequestId = 0;
  private lastOpenedPath: string | undefined;
  private quitting = false;
  private updater!: Updater;
  private corsBridge!: ReturnType<typeof installCorsBridge>;

  private readonly runtimeLocation = {
    isPackaged: app.isPackaged,
    resourcesPath: process.resourcesPath,
    appRoot: this.appRoot,
    platform: process.platform,
    arch: process.arch,
    env: process.env,
  };
  private readonly bundled: BundledRuntime | null = findBundledRuntime(this.runtimeLocation);
  /** Per-launch token of the local sidecars (backend/localToken.ts); in memory only. */
  private readonly localToken = createLocalToken();
  private readonly githubOAuthApp = localOAuthApp(process.env, app.isPackaged);
  private readonly githubSignIn = new GitHubSignInWindow();

  private readonly engines = new EngineDetector({
    features: FEATURES,
    detect: { platform: process.platform, env: process.env, home: homeDir() },
    configDirs: () => this.settings.get(),
    log: (message) => this.log(`Assistant engine check: ${message}`),
  });

  private readonly backend = new SidecarManager({
    getConfig: () => {
      const s = this.settings.get();
      return {
        mode: s.backendMode,
        assistantMode: s.assistantMode,
        pythonPath: s.pythonPath,
        besserCheckoutPath: s.besserCheckoutPath,
        agentWsUrl: s.agentWsUrl,
      };
    },
    getLlmKey: () => this.keyStore.get(),
    getEngine: () => this.engines.choose(this.settings.get()),
    logs: { backend: this.backendLog, agent: this.agentLog },
    backendDir: path.join(this.userData, 'backend'),
    agentDir: path.join(this.userData, 'agent'),
    bundled: this.bundled,
    launcher: launcherPath(this.runtimeLocation),
    // Decides the sidecars' allowed origins: a packaged app has none, so app://besser only.
    devServerUrl,
    localToken: this.localToken,
    githubOAuthApp: this.githubOAuthApp,
    preferredBackendPorts: [19000, 19001, 19002],
    preferredAgentPorts: [19010, 19011, 19012],
    timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
  });

  /** The app's language: the editor's (Settings › language in the webapp), else the system's. */
  private language() {
    return resolveLanguage(this.settings.get().language, app.getLocale());
  }

  private t(key: string, vars?: Record<string, string | number>): string {
    return translate(this.language(), key, vars);
  }

  log(message: string): void {
    this.mainLog.log('main', message);
  }

  async start(initialFiles: string[]): Promise<void> {
    this.log(
      `Starting ${PRODUCT_NAME} ${app.getVersion()} (electron ${process.versions.electron}, ${isDev ? 'dev' : app.isPackaged ? 'packaged' : 'unpackaged'})`,
    );
    this.log(describeEngines(FEATURES));
    this.log(
      `GitHub sign-in: through the active backend's OAuth flow in an auth window; local backend ${this.githubOAuthApp ? 'has an OAuth app' : 'has no OAuth app (hosted or custom backend only)'}.`,
    );
    const ignored = ignoredDevEnv(process.env, app.isPackaged);
    if (ignored.length) this.log(`Ignoring development-only ${ignored.join(', ')} in a packaged app.`);
    for (const file of this.settings.get().recentFiles) this.knownPaths.add(file);
    for (const record of Object.values(this.settings.get().projectFiles)) this.knownPaths.add(record.path);
    this.fileQueue.push(...initialFiles);

    handleAppProtocol(session.defaultSession, {
      webappRoot: this.webappRoot,
      pagesRoot: this.pagesRoot,
      webappCsp: () => buildWebappCsp(this.runtime),
      pagesCsp: DESKTOP_PAGES_CSP,
    });
    this.corsBridge = installCorsBridge(session.defaultSession);
    if (process.env.BESSER_DESKTOP_LOG_REQUESTS === '1') this.logRequests();
    this.log(
      this.bundled
        ? `Bundled runtime: ${this.bundled.dir} (Python ${this.bundled.pythonVersion}, agent ${this.bundled.agent ? 'yes' : 'no'}, TensorFlow ${this.bundled.tensorflow ? 'yes' : 'no'})`
        : 'No bundled runtime.',
    );
    // The editor needs no device permissions beyond the clipboard and the assistant's microphone.
    session.defaultSession.setPermissionRequestHandler((contents, permission, callback) => {
      const origin = originOf(contents.getURL());
      const trusted = origin !== null && allowedMainOrigins(devServerUrl).includes(origin);
      callback(trusted && ['clipboard-sanitized-write', 'clipboard-read', 'media', 'fullscreen'].includes(permission));
    });

    this.updater = createUpdater(
      {
        isPackaged: app.isPackaged,
        isDev,
        env: process.env,
        platform: process.platform,
        linuxPackageType: readPackageType(),
      },
      (m) => this.mainLog.log('updater', m),
    );

    this.registerIpc();
    this.backend.on('status', (status) => this.broadcastStatus(status));
    this.backend.on('gave-up', (reason) => void this.fallBackToHosted(reason));
    this.backend.on('runtime-changed', (runtime) => {
      this.applyRuntime(runtime);
      void this.loadEditor(false);
    });
    this.buildMenu();

    if (!devServerUrl && !fs.existsSync(path.join(this.webappRoot, 'index.html'))) {
      dialog.showErrorBox(
        'Webapp build missing',
        `No webapp build at ${this.webappRoot}.\nRun "npm run build:desktop" at the repository root first.`,
      );
    }

    this.openMainWindow();
    await this.loadEditor(true);

    app.on('activate', () => {
      if (!this.mainWindow) {
        this.openMainWindow();
        void this.loadEditor(false);
      }
    });
    app.on('window-all-closed', () => {
      if (process.platform !== 'darwin') app.quit();
    });
    app.on('before-quit', (event) => {
      if (this.quitting) return;
      event.preventDefault();
      void this.confirmUnsavedFiles().then((proceed) => {
        if (!proceed) return;
        this.quitting = true;
        const timeout = new Promise((resolve) => setTimeout(resolve, 7_000));
        void Promise.race([this.backend.stop(), timeout]).finally(() => app.quit());
      });
    });

    if (this.settings.get().checkForUpdatesOnStart) {
      setTimeout(() => void this.updater.check(false), 15_000);
    }
  }

  focus(): void {
    if (!this.mainWindow) return;
    if (this.mainWindow.isMinimized()) this.mainWindow.restore();
    this.mainWindow.focus();
  }

  openFile(filePath: string): void {
    this.fileQueue.push(filePath);
    this.flushFiles();
    this.focus();
  }

  // --- windows -----------------------------------------------------------------------------

  private openMainWindow(): void {
    this.unsavedChecked = false;
    const win = createMainWindow(
      this.paths,
      path.join(this.userData, 'window-state.json'),
      () => [...allowedMainOrigins(devServerUrl), DESKTOP_PAGES_ORIGIN],
      (m) => this.log(m),
    );
    win.webContents.on('did-start-navigation', (details) => {
      if (details.isMainFrame && !details.isSameDocument) this.rendererReady = false;
    });
    win.on('close', (event) => {
      // Closing the editor window (which quits on Windows/Linux) asks about project files first.
      if (this.unsavedChecked || this.quitting) return;
      event.preventDefault();
      void this.confirmUnsavedFiles().then((proceed) => {
        if (proceed && !win.isDestroyed()) win.close();
      });
    });
    win.on('closed', () => {
      if (this.mainWindow === win) this.mainWindow = null;
    });
    this.mainWindow = win;
  }

  /** Decide the backend, show the splash while a local one starts, then load the editor. */
  private async loadEditor(prepare: boolean): Promise<void> {
    const win = this.mainWindow;
    if (!win) return;
    if (prepare) {
      void win.loadURL(`${DESKTOP_PAGES_ORIGIN}/splash.html`);
      this.applyRuntime(await this.backend.prepare());
      const started = Date.now();
      const [backendReady, agentReady] = await Promise.all([
        this.runtime.activeBackend === 'local' ? this.backend.waitUntilReady(90_000) : Promise.resolve(true),
        // The assistant reconnects on its own: do not hold the editor for a slow agent.
        this.runtime.activeAgent === 'local' ? this.backend.waitForAgent(30_000) : Promise.resolve(true),
      ]);
      this.log(
        `Sidecars: backend ${backendReady ? 'ready' : 'not ready'}, agent ${agentReady ? 'ready' : 'not ready'} after ${Date.now() - started} ms.`,
      );
    }
    if (win.isDestroyed()) return;
    const target = devServerUrl ?? `${APP_ORIGIN}/`;
    this.log(`Loading ${target} (backend ${this.runtime.activeBackend}: ${this.runtime.backendUrl})`);
    await win.loadURL(target).catch((error) => this.log(`Load failed: ${String(error)}`));
  }

  private applyRuntime(runtime: DesktopRuntime): void {
    this.runtime = runtime;
    // The hosted backend and agent do not accept app://besser as an origin; bridge them.
    this.corsBridge.setTargets(bridgeTargetsFor([runtime.backendUrl, runtime.agentWsUrl], HOSTED_EDITOR_ORIGIN));
  }

  private async fallBackToHosted(reason: string): Promise<void> {
    if (this.settings.get().backendMode === 'hosted') return;
    this.log(`Falling back to the hosted backend: ${reason}`);
    // The backend only: a local assistant keeps running.
    this.applyRuntime(
      withLocalToken(
        { ...this.runtime, backendUrl: HOSTED_BACKEND_URL, activeBackend: 'hosted', fallbackReason: reason },
        this.localToken,
      ),
    );
    await this.loadEditor(false);
  }

  /** One restart at a time; requests during one share a single follow-up (backend/coalesce.ts). */
  private readonly restarts = coalesced(async () => {
    this.log('Restarting the backend.');
    await this.backend.stop();
    await this.loadEditor(true);
  });

  private restartBackend(): Promise<void> {
    return this.restarts();
  }

  /** Test/diagnostic aid (BESSER_DESKTOP_LOG_REQUESTS=1): every network request's URL to logs/requests.log. */
  private logRequests(): void {
    const requestLog = new RotatingLog(path.join(this.logsDir, 'requests.log'));
    session.defaultSession.webRequest.onBeforeRequest((details, callback) => {
      if (!details.url.startsWith('app://') && !details.url.startsWith('devtools://')) {
        let shown = details.url;
        try {
          const url = new URL(details.url);
          shown = `${url.protocol}//${url.host}${url.pathname}`;
        } catch {
          // keep as is
        }
        requestLog.log('request', `${details.method} ${shown}`);
      }
      callback({});
    });
  }

  private async useHostedAssistant(): Promise<void> {
    this.log('Switching the assistant to the hosted service.');
    this.settings.update({ assistantMode: 'hosted' });
    await this.restartBackend();
  }

  private openSettings(): void {
    if (this.settingsWindow && !this.settingsWindow.isDestroyed()) {
      this.settingsWindow.focus();
      return;
    }
    this.settingsWindow = createPageWindow(
      'settings.html',
      this.paths,
      this.mainWindow,
      (m) => this.log(m),
      { width: 680, height: 860 },
      'Settings',
    );
    this.settingsWindow.on('closed', () => (this.settingsWindow = null));
  }

  private showAbout(): void {
    if (this.aboutWindow && !this.aboutWindow.isDestroyed()) {
      this.aboutWindow.focus();
      return;
    }
    this.aboutWindow = createPageWindow(
      'about.html',
      this.paths,
      this.mainWindow,
      (m) => this.log(m),
      { width: 440, height: 460 },
      `About ${PRODUCT_NAME}`,
    );
    this.aboutWindow.on('closed', () => (this.aboutWindow = null));
  }

  private buildMenu(): void {
    const template = buildMenuTemplate(
      {
        appName: PRODUCT_NAME,
        platform: process.platform,
        isDev: isDev || !app.isPackaged,
        recentFiles: this.settings.get().recentFiles,
      },
      {
        sendCommand: (command) => this.sendMenuCommand(command),
        openProject: () => void this.openProjectDialog().then((file) => file && this.deliverFile(file)),
        openRecent: (file) => this.openFile(file),
        clearRecent: () => {
          this.settings.update({ recentFiles: [] });
          app.clearRecentDocuments();
          this.buildMenu();
        },
        openSettings: () => this.openSettings(),
        showAbout: () => this.showAbout(),
        openLogsFolder: () => void shell.openPath(this.logsDir),
        openExternal: (url) => {
          if (isSafeExternalUrl(url)) void shell.openExternal(url);
        },
        checkForUpdates: () => void this.checkForUpdatesInteractive(),
        restartBackend: () => void this.restartBackend(),
      },
      { docs: DOCS_URL, editorDocs: EDITOR_DOCS_URL, issues: ISSUES_URL, repo: REPO_URL },
    );
    Menu.setApplicationMenu(Menu.buildFromTemplate(template));
  }

  private sendMenuCommand(command: MenuCommand): void {
    const win = this.mainWindow;
    if (!win) return;
    win.webContents.send(IPC.menuCommand, command);
  }

  private async checkForUpdatesInteractive(): Promise<void> {
    const result = await this.updater.check(true);
    const message =
      result.status === 'disabled'
        ? result.reason
        : result.status === 'available'
          ? this.t('dialogs.updates.available', { version: result.version })
          : result.status === 'up-to-date'
            ? this.t('dialogs.updates.upToDate', { version: app.getVersion() })
            : result.status === 'no-release'
              ? this.t('dialogs.updates.noRelease', { version: app.getVersion() })
              : this.t('dialogs.updates.failed', { error: result.message });
    const options = { type: 'info' as const, title: this.t('dialogs.updates.title'), message, buttons: ['OK'] };
    if (this.mainWindow) await dialog.showMessageBox(this.mainWindow, options);
    else await dialog.showMessageBox(options);
  }

  // --- project files -----------------------------------------------------------------------

  private flushFiles(): void {
    if (!this.rendererReady || !this.mainWindow) return;
    while (this.fileQueue.length > 0) {
      const filePath = this.fileQueue.shift()!;
      try {
        this.deliverFile(readProjectFile(filePath));
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        this.log(`Could not open ${filePath}: ${message}`);
        void dialog.showMessageBox(this.mainWindow, {
          type: 'error',
          message: 'Could not open the project file',
          detail: `${filePath}\n\n${message}`,
        });
      }
    }
  }

  private deliverFile(file: OpenedProjectFile): void {
    this.rememberPath(file.filePath);
    this.lastOpenedPath = file.filePath;
    this.mainWindow?.webContents.send(IPC.projectFileOpened, file);
  }

  private rememberPath(filePath: string): void {
    this.knownPaths.add(filePath);
    this.settings.update({ recentFiles: addRecentFile(this.settings.get().recentFiles, filePath) });
    if (process.platform !== 'linux') app.addRecentDocument(filePath);
    this.buildMenu();
  }

  private async openProjectDialog(): Promise<OpenedProjectFile | null> {
    const options: Electron.OpenDialogOptions = {
      title: 'Open Project',
      properties: ['openFile'],
      filters: PROJECT_FILE_FILTERS,
      defaultPath: this.lastOpenedPath ? path.dirname(this.lastOpenedPath) : undefined,
    };
    const result = this.mainWindow
      ? await dialog.showOpenDialog(this.mainWindow, options)
      : await dialog.showOpenDialog(options);
    if (result.canceled || result.filePaths.length === 0) return null;
    try {
      return readProjectFile(result.filePaths[0]);
    } catch (error) {
      await dialog.showMessageBox({
        type: 'error',
        message: 'Could not open the project file',
        detail: error instanceof Error ? error.message : String(error),
      });
      return null;
    }
  }

  /**
   * Before quitting (or closing the editor window): projects whose `.besser` file is out of date
   * get a Save / Don't Save / Cancel question. Resolves true to go on. Asked once per quit.
   */
  private async confirmUnsavedFiles(): Promise<boolean> {
    if (this.unsavedChecked) return true;
    const projectFiles = this.settings.get().projectFiles;
    const win = this.mainWindow;
    if (!win || win.isDestroyed() || !this.rendererReady || Object.keys(projectFiles).length === 0) {
      this.unsavedChecked = true;
      return true;
    }
    const unsaved = validUnsaved(await this.askEditorForUnsaved(win, buildUnsavedQuery(projectFiles)), projectFiles);
    if (unsaved.length === 0) {
      this.unsavedChecked = true;
      return true;
    }
    const text = unsavedDialog(unsaved, projectFiles, (key, vars) => this.t(key, vars));
    const { response } = await dialog.showMessageBox(win, {
      type: 'warning',
      message: text.message,
      detail: text.detail,
      buttons: text.buttons,
      defaultId: 0,
      cancelId: 2,
      noLink: true,
    });
    const choice = choiceOf(response);
    if (choice === 'cancel') return false;
    if (choice === 'save') {
      for (const project of unsaved) {
        const record = projectFiles[project.projectId];
        try {
          writeProjectFile(record.path, project.content);
          this.settings.update({
            projectFiles: setProjectFile(this.settings.get().projectFiles, project.projectId, {
              path: record.path,
              savedFingerprint: project.fingerprint,
            }),
          });
          this.log(`Saved project to ${record.path} before quitting.`);
        } catch (error) {
          this.log(`Could not save ${record.path}: ${String(error)}`);
          await dialog.showMessageBox(win, {
            type: 'error',
            message: this.t('dialogs.saveFailed'),
            detail: `${record.path}\n\n${error instanceof Error ? error.message : String(error)}`,
          });
          return false;
        }
      }
    }
    this.unsavedChecked = true;
    return true;
  }

  /** The editor's list of projects that differ from their file; [] if it does not answer in time. */
  private askEditorForUnsaved(win: BrowserWindow, query: ReturnType<typeof buildUnsavedQuery>): Promise<unknown> {
    const requestId = ++this.unsavedRequestId;
    return new Promise((resolve) => {
      const timer = setTimeout(() => done([]), 3_000);
      const onReply = (event: IpcMainEvent, id: unknown, answer: unknown) => {
        if (id !== requestId || event.sender !== win.webContents) return;
        done(answer);
      };
      const done = (answer: unknown) => {
        clearTimeout(timer);
        ipcMain.removeListener(IPC.unsavedReply, onReply);
        resolve(answer);
      };
      ipcMain.on(IPC.unsavedReply, onReply);
      win.webContents.send(IPC.unsavedQuery, requestId, query);
    });
  }

  private rememberProjectFile(projectId: string, filePath: string, fingerprint?: string): void {
    this.settings.update({
      projectFiles: setProjectFile(this.settings.get().projectFiles, projectId, {
        path: filePath,
        ...(fingerprint ? { savedFingerprint: fingerprint } : {}),
      }),
    });
  }

  private async saveProject(request: SaveProjectRequest): Promise<{ filePath: string } | null> {
    let filePath =
      !request.saveAs && request.projectId ? this.settings.get().projectFiles[request.projectId]?.path : undefined;
    // A remembered file whose folder is gone (moved drive, deleted folder): ask again.
    if (filePath && !fs.existsSync(path.dirname(filePath))) filePath = undefined;
    if (!filePath) {
      const defaultDir = this.lastOpenedPath ? path.dirname(this.lastOpenedPath) : app.getPath('documents');
      const options: Electron.SaveDialogOptions = {
        title: 'Save Project',
        defaultPath: path.join(defaultDir, suggestedFileName(request.suggestedName)),
        filters: PROJECT_FILE_FILTERS,
      };
      const result = this.mainWindow
        ? await dialog.showSaveDialog(this.mainWindow, options)
        : await dialog.showSaveDialog(options);
      if (result.canceled || !result.filePath) return null;
      filePath = withProjectExtension(result.filePath);
    }
    writeProjectFile(filePath, request.content);
    if (request.projectId) this.rememberProjectFile(request.projectId, filePath, request.fingerprint);
    this.rememberPath(filePath);
    this.mainWindow?.setRepresentedFilename(filePath);
    this.log(`Saved project to ${filePath}`);
    return { filePath };
  }

  // --- IPC ---------------------------------------------------------------------------------

  private runtimeInfo(): RuntimeInfo {
    return {
      ...withoutLocalToken(this.runtime),
      appVersion: app.getVersion(),
      platform: process.platform,
      arch: process.arch,
      electronVersion: process.versions.electron,
      chromeVersion: process.versions.chrome,
      isPackaged: app.isPackaged,
      backendMode: this.settings.get().backendMode,
      logsDir: this.logsDir,
    };
  }

  private broadcastStatus(status: BackendStatus): void {
    for (const win of BrowserWindow.getAllWindows()) {
      if (!win.isDestroyed()) win.webContents.send(IPC.backendStatus, status);
    }
  }

  private registerIpc(): void {
    const editorOrigins = () => allowedMainOrigins(devServerUrl);
    const fromEditor = (event: IpcMainEvent | IpcMainInvokeEvent) =>
      isInternalUrl(event.senderFrame?.url ?? '', editorOrigins());
    const fromPages = (event: IpcMainEvent | IpcMainInvokeEvent) =>
      isInternalUrl(event.senderFrame?.url ?? '', [DESKTOP_PAGES_ORIGIN]);
    const fromAny = (event: IpcMainEvent | IpcMainInvokeEvent) => fromEditor(event) || fromPages(event);

    const handle = <A extends unknown[], R>(
      channel: string,
      allowed: (event: IpcMainInvokeEvent) => boolean,
      fn: (...args: A) => R | Promise<R>,
    ) =>
      ipcMain.handle(channel, (event, ...args) => {
        if (!allowed(event)) throw new Error(`Blocked ${channel} from ${event.senderFrame?.url}`);
        return fn(...(args as A));
      });

    ipcMain.on(IPC.runtimeSync, (event) => {
      // Only the editor gets the local token; the desktop pages never talk to a sidecar.
      event.returnValue = fromEditor(event) ? this.runtime : fromPages(event) ? withoutLocalToken(this.runtime) : null;
    });
    ipcMain.on(IPC.rendererReady, (event) => {
      if (!fromEditor(event) || event.sender !== this.mainWindow?.webContents) return;
      this.rendererReady = true;
      this.flushFiles();
    });
    ipcMain.on(IPC.openSettings, (event) => {
      if (fromAny(event)) this.openSettings();
    });
    ipcMain.on(IPC.setLanguage, (event, language: unknown) => {
      if (!fromEditor(event) || !isDesktopLanguage(language) || language === this.settings.get().language) return;
      this.settings.update({ language });
      // The desktop's own windows re-render in the new language.
      for (const win of [this.settingsWindow, this.aboutWindow]) if (win && !win.isDestroyed()) win.webContents.reload();
    });
    ipcMain.on(IPC.useHostedAssistant, (event) => {
      if (fromAny(event)) void this.useHostedAssistant();
    });

    handle(IPC.getRuntimeInfo, fromAny, () => this.runtimeInfo());
    // The splash (editor preload, app://desktop page) and the Settings/About pages.
    handle(IPC.pageStrings, fromPages, () => ({ language: this.language(), strings: desktopStrings(this.language()) }));
    handle(IPC.getAppVersion, fromAny, () => app.getVersion());
    handle(IPC.getBackendStatus, fromAny, () => this.backend.getStatus());
    handle(IPC.checkForUpdates, fromAny, () => this.updater.check(true));
    handle(IPC.openProjectFile, fromEditor, async () => {
      const file = await this.openProjectDialog();
      if (file) {
        this.rememberPath(file.filePath);
        this.lastOpenedPath = file.filePath;
      }
      return file;
    });
    handle(IPC.githubSignIn, fromEditor, async () => {
      const runtime = this.runtime;
      const available = signInAvailability(runtime.activeBackend, !!this.githubOAuthApp);
      if (!available.ok) return { status: 'unavailable', reason: available.reason } as const;
      const result = await this.githubSignIn.run({
        backendUrl: runtime.backendUrl,
        localToken: runtime.activeBackend === 'local' ? runtime.localToken : undefined,
        parent: this.mainWindow,
        icon: this.paths.icon,
        title: 'Sign in with GitHub',
        log: (m) => this.log(m),
      });
      this.focus();
      return result;
    });
    handle(IPC.associateProjectFile, fromEditor, (association: ProjectFileAssociation) => {
      // Only a file this app opened or saved, for a project id of a sane shape.
      if (
        !association ||
        typeof association.projectId !== 'string' ||
        !/^[\w.:-]{1,200}$/.test(association.projectId) ||
        typeof association.filePath !== 'string' ||
        !this.knownPaths.has(association.filePath)
      ) {
        return false;
      }
      this.rememberProjectFile(association.projectId, association.filePath, association.fingerprint);
      return true;
    });
    handle(IPC.saveProjectFile, fromEditor, (request: SaveProjectRequest) => this.saveProject(request));
    handle(IPC.revealInFolder, fromEditor, (filePath: string) => {
      if (typeof filePath !== 'string' || !this.knownPaths.has(filePath) || !fs.existsSync(filePath)) return false;
      shell.showItemInFolder(filePath);
      return true;
    });

    handle(IPC.settingsGet, fromPages, async () => ({
      settings: this.settings.get(),
      engines: await this.engines.statuses(),
      status: this.backend.getStatus(),
      logsDir: this.logsDir,
      defaults: normalizeSettings({}, DEFAULT_SETTINGS),
      llmKey: this.keyStore.info(),
      bundled: this.bundled
        ? {
            available: true,
            pythonVersion: this.bundled.pythonVersion,
            hasAgent: !!this.bundled.agent,
            tensorflow: this.bundled.tensorflow,
            dir: this.bundled.dir,
          }
        : { available: false },
    }));
    handle(IPC.settingsSetLlmKey, fromPages, async (provider: unknown, key: unknown) => {
      if (!isLlmKeyProvider(provider) || typeof key !== 'string') throw new Error('Invalid key request');
      const info = this.keyStore.set(provider, key);
      this.settings.update({ llmProvider: provider });
      this.log(`LLM key ${info.configured ? `set for ${provider} (${info.storage})` : 'cleared'}.`);
      if (this.runtime.activeAgent === 'local') void this.restartBackend();
      return info;
    });
    handle(IPC.settingsClearLlmKey, fromPages, async () => {
      const info = this.keyStore.clear();
      this.log('LLM key cleared.');
      if (this.runtime.activeAgent === 'local') void this.restartBackend();
      return info;
    });
    handle(IPC.settingsSave, fromPages, async (patch: Partial<DesktopSettings>) => {
      const before = this.settings.get();
      // recentFiles and projectFiles are managed by the app, not the Settings window.
      const { recentFiles: _ignored, projectFiles: _files, language: _language, ...rest } = (
        patch && typeof patch === 'object' ? patch : {}
      ) as Partial<DesktopSettings>;
      const after = this.settings.update(rest);
      if (needsBackendRestart(before, after)) void this.restartBackend();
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
    handle(IPC.settingsRestartBackend, fromPages, () => this.restartBackend());
    handle(IPC.settingsCheckEngines, fromPages, async () => {
      const statuses = await this.engines.refresh();
      // The engine in use can answer now (e.g. the user just signed in): restart to clear the notice.
      const inUse = statuses.find((s) => s.engine === this.runtime.assistantEngine);
      if (this.runtime.assistantNotice && inUse && (inUse.state === 'ready' || inUse.state === 'unknown')) {
        void this.restartBackend();
      }
      return statuses;
    });
    handle(IPC.settingsOpenLogs, fromPages, async () => {
      await shell.openPath(this.logsDir);
    });
  }
}

function readPackageType(): string | undefined {
  try {
    return fs.readFileSync(path.join(process.resourcesPath, 'package-type'), 'utf8');
  } catch {
    return undefined;
  }
}

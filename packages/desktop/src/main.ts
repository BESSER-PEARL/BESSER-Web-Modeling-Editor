/**
 * Main process of the BESSER desktop app.
 *
 *   Electron main ──spawns──▶ bundled python ─▶ BESSER backend   (127.0.0.1:<port>, /health)
 *        │                                  └▶ modeling agent (ws://127.0.0.1:<port>)
 *        │  app:// protocol (webapp build + desktop pages, with CSP)
 *        ▼
 *   BrowserWindow (sandboxed) ── preload: window.besserDesktop ──▶ webapp
 *
 * This file is the app's lifecycle (single instance, start, the editor window, quit) and owns
 * its state; the seams live beside it in `app/`: IPC handlers (`ipcHandlers.ts`), project files
 * (`projectFileController.ts`), the menu (`menuController.ts`), the Settings/About windows
 * (`pageWindows.ts`) and the request log (`requestLog.ts`).
 * See packages/desktop/README.md for the full picture.
 */
import fs from 'node:fs';
import path from 'node:path';
import { app, BrowserWindow, dialog, nativeTheme, session, safeStorage } from 'electron';

import { SidecarManager } from './backend/SidecarManager';
import { findBundledRuntime, launcherPath, type BundledRuntime } from './backend/bundledRuntime';
import { resolveRuntime } from './backend/urls';
import { localizeNotice } from './backend/modes';
import { LlmKeyStore } from './settings/keyStore';
import { EngineDetector } from './engines/engineChoice';
import { homeDir } from './engines/cliEngines';
import { describeEngines, FEATURES } from './shared/features';
import { coalesced } from './backend/coalesce';
import { createLocalToken, withLocalToken, withoutLocalToken } from './backend/localToken';
import { GitHubSignInWindow } from './github/githubSignInWindow';
import { localOAuthApp } from './github/oauthApp';
import { resolveLanguage, translate } from './i18n/desktopI18n';
import { devOnlyEnv, ignoredDevEnv } from './shared/devEnv';
import { SettingsStore } from './settings/settings';
import { RotatingLog } from './logging/RotatingLog';
import { registerAppScheme, handleAppProtocol } from './protocol/appProtocol';
import { bridgeTargetsFor, installCorsBridge } from './protocol/corsBridge';
import { projectFilesFromArgv } from './files/projectFiles';
import { createUpdater, type Updater } from './updates/updates';
import { allowedMainOrigins, buildWebappCsp, DESKTOP_PAGES_CSP, originOf } from './window/security';
import { createMainWindow, type WindowPaths } from './window/windows';
import {
  APP_ORIGIN,
  DESKTOP_PAGES_ORIGIN,
  IPC,
  type AppTheme,
  type BackendStatus,
  type DesktopRuntime,
  type RuntimeInfo,
} from './shared/contract';
import { HOSTED_BACKEND_URL, HOSTED_EDITOR_ORIGIN } from './shared/defaults';
import { registerIpc, type IpcHost } from './app/ipcHandlers';
import { MenuController } from './app/menuController';
import { PageWindows } from './app/pageWindows';
import { ProjectFileController } from './app/projectFileController';
import { logRequests } from './app/requestLog';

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

class DesktopApp implements IpcHost {
  private readonly userData = app.getPath('userData');
  readonly devServerUrl = devServerUrl;
  readonly logsDir = path.join(this.userData, 'logs');
  readonly settings = new SettingsStore(path.join(this.userData, 'settings.json'));
  private readonly mainLog = new RotatingLog(path.join(this.logsDir, 'main.log'));
  private readonly backendLog = new RotatingLog(path.join(this.logsDir, 'backend.log'));
  private readonly agentLog = new RotatingLog(path.join(this.logsDir, 'agent.log'));
  readonly keyStore = new LlmKeyStore(path.join(this.userData, 'secrets.json'), safeStorage);
  private readonly appRoot = app.getAppPath();
  private readonly paths: WindowPaths = {
    preload: path.join(__dirname, 'preload.cjs'),
    pagesPreload: path.join(__dirname, 'pagesPreload.cjs'),
    icon: path.join(this.appRoot, 'build-resources', 'icons', '512x512.png'),
  };
  readonly iconPath = this.paths.icon;
  private readonly webappRoot =
    devOnlyEnv(process.env, app.isPackaged, 'BESSER_DESKTOP_WEBAPP_DIR') || path.join(this.appRoot, 'dist-webapp');
  private readonly pagesRoot = path.join(this.appRoot, 'static');

  private window: BrowserWindow | null = null;
  private currentRuntime: DesktopRuntime = resolveRuntime({ mode: 'hosted' });
  private rendererReady = false;
  private quitting = false;
  updater!: Updater;
  private corsBridge!: ReturnType<typeof installCorsBridge>;

  private readonly runtimeLocation = {
    isPackaged: app.isPackaged,
    resourcesPath: process.resourcesPath,
    appRoot: this.appRoot,
    platform: process.platform,
    arch: process.arch,
    env: process.env,
  };
  readonly bundled: BundledRuntime | null = findBundledRuntime(this.runtimeLocation);
  /** Per-launch token of the local sidecars (backend/localToken.ts); in memory only. */
  private readonly localToken = createLocalToken();
  private readonly githubOAuthApp = localOAuthApp(process.env, app.isPackaged);
  readonly hasGitHubOAuthApp = !!this.githubOAuthApp;
  readonly githubSignIn = new GitHubSignInWindow();

  readonly pages = new PageWindows({
    paths: this.paths,
    productName: PRODUCT_NAME,
    mainWindow: () => this.window,
    log: (m) => this.log(m),
  });

  readonly files = new ProjectFileController({
    settings: this.settings,
    mainWindow: () => this.window,
    rendererReady: () => this.rendererReady,
    recentFilesChanged: () => this.menu.build(),
    t: (key, vars) => this.t(key, vars),
    log: (m) => this.log(m),
  });

  private readonly menu = new MenuController({
    productName: PRODUCT_NAME,
    isDev: isDev || !app.isPackaged,
    logsDir: this.logsDir,
    settings: this.settings,
    mainWindow: () => this.window,
    updater: () => this.updater,
    openProject: () => void this.files.openFromMenu(),
    openRecent: (file) => this.openFile(file),
    openSettings: () => this.pages.openSettings(),
    showAbout: () => this.pages.showAbout(),
    restartBackend: () => void this.restartBackend(),
    t: (key, vars) => this.t(key, vars),
  });

  readonly engines = new EngineDetector({
    features: FEATURES,
    detect: { platform: process.platform, env: process.env, home: homeDir() },
    configDirs: () => this.settings.get(),
    log: (message) => this.log(`Assistant engine check: ${message}`),
  });

  readonly backend = new SidecarManager({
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
  language() {
    return resolveLanguage(this.settings.get().language, app.getLocale());
  }

  private t(key: string, vars?: Record<string, string | number>): string {
    return translate(this.language(), key, vars);
  }

  log(message: string): void {
    this.mainLog.log('main', message);
  }

  runtime(): DesktopRuntime {
    return this.currentRuntime;
  }

  mainWindow(): BrowserWindow | null {
    return this.window;
  }

  applyTheme(theme: AppTheme): void {
    // Chromium's prefers-color-scheme in every window (the pages' CSS follows it, live) and the
    // native dialogs. The editor itself keys on its own data-theme, so it is not affected.
    if (nativeTheme.themeSource !== theme) nativeTheme.themeSource = theme;
  }

  editorReady(): void {
    this.rendererReady = true;
    this.files.flush();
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
    this.files.enqueue(...initialFiles);
    // Before any window: the splash, Settings and About in the editor's theme from last time.
    this.applyTheme(this.settings.get().theme);

    handleAppProtocol(session.defaultSession, {
      webappRoot: this.webappRoot,
      pagesRoot: this.pagesRoot,
      webappCsp: () => buildWebappCsp(this.currentRuntime),
      pagesCsp: DESKTOP_PAGES_CSP,
    });
    this.corsBridge = installCorsBridge(session.defaultSession);
    if (process.env.BESSER_DESKTOP_LOG_REQUESTS === '1') logRequests(session.defaultSession, this.logsDir);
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

    registerIpc(this);
    this.backend.on('status', (status) => this.broadcastStatus(status));
    this.backend.on('gave-up', (reason) => void this.fallBackToHosted(reason));
    this.backend.on('runtime-changed', (runtime) => {
      this.applyRuntime(runtime);
      void this.loadEditor(false);
    });
    this.menu.build();

    if (!devServerUrl && !fs.existsSync(path.join(this.webappRoot, 'index.html'))) {
      dialog.showErrorBox(
        'Webapp build missing',
        `No webapp build at ${this.webappRoot}.\nRun "npm run build:desktop" at the repository root first.`,
      );
    }

    this.openMainWindow();
    await this.loadEditor(true);

    app.on('activate', () => {
      if (!this.window) {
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
      void this.files.confirmUnsaved().then((proceed) => {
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
    if (!this.window) return;
    if (this.window.isMinimized()) this.window.restore();
    this.window.focus();
  }

  openFile(filePath: string): void {
    this.files.enqueue(filePath);
    this.files.flush();
    this.focus();
  }

  // --- the editor window -------------------------------------------------------------------

  private openMainWindow(): void {
    this.files.resetUnsavedCheck();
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
      if (this.files.unsavedAnswered || this.quitting) return;
      event.preventDefault();
      void this.files.confirmUnsaved().then((proceed) => {
        if (proceed && !win.isDestroyed()) win.close();
      });
    });
    win.on('closed', () => {
      if (this.window === win) this.window = null;
    });
    this.window = win;
  }

  /** Decide the backend, show the splash while a local one starts, then load the editor. */
  private async loadEditor(prepare: boolean): Promise<void> {
    const win = this.window;
    if (!win) return;
    if (prepare) {
      void win.loadURL(`${DESKTOP_PAGES_ORIGIN}/splash.html`);
      this.applyRuntime(await this.backend.prepare());
      const started = Date.now();
      const [backendReady, agentReady] = await Promise.all([
        this.currentRuntime.activeBackend === 'local' ? this.backend.waitUntilReady(90_000) : Promise.resolve(true),
        // The assistant reconnects on its own: do not hold the editor for a slow agent.
        this.currentRuntime.activeAgent === 'local' ? this.backend.waitForAgent(30_000) : Promise.resolve(true),
      ]);
      this.log(
        `Sidecars: backend ${backendReady ? 'ready' : 'not ready'}, agent ${agentReady ? 'ready' : 'not ready'} after ${Date.now() - started} ms.`,
      );
    }
    if (win.isDestroyed()) return;
    const target = devServerUrl ?? `${APP_ORIGIN}/`;
    this.log(`Loading ${target} (backend ${this.currentRuntime.activeBackend}: ${this.currentRuntime.backendUrl})`);
    await win.loadURL(target).catch((error) => this.log(`Load failed: ${String(error)}`));
  }

  // --- backend and runtime -----------------------------------------------------------------

  private applyRuntime(runtime: DesktopRuntime): void {
    this.currentRuntime = runtime;
    // The hosted backend and agent do not accept app://besser as an origin; bridge them.
    this.corsBridge.setTargets(bridgeTargetsFor([runtime.backendUrl, runtime.agentWsUrl], HOSTED_EDITOR_ORIGIN));
  }

  private async fallBackToHosted(reason: string): Promise<void> {
    if (this.settings.get().backendMode === 'hosted') return;
    this.log(`Falling back to the hosted backend: ${reason}`);
    // The backend only: a local assistant keeps running.
    this.applyRuntime(
      withLocalToken(
        { ...this.currentRuntime, backendUrl: HOSTED_BACKEND_URL, activeBackend: 'hosted', fallbackReason: reason },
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

  restartBackend(): Promise<void> {
    return this.restarts();
  }

  async useHostedAssistant(): Promise<void> {
    this.log('Switching the assistant to the hosted service.');
    this.settings.update({ assistantMode: 'hosted' });
    await this.restartBackend();
  }

  runtimeInfo(): RuntimeInfo {
    return {
      // The editor asks again after a language change, for the notice in the new language.
      ...localizeNotice(withoutLocalToken(this.currentRuntime), this.language()),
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
}

function readPackageType(): string | undefined {
  try {
    return fs.readFileSync(path.join(process.resourcesPath, 'package-type'), 'utf8');
  } catch {
    return undefined;
  }
}

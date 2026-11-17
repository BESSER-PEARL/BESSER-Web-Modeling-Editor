/**
 * The contract between the main process, the preloads and the renderer.
 *
 * This file holds types and string constants only (no Node or Electron import), so the
 * sandboxed preloads can bundle it. The webapp keeps its own narrow copy of the part it
 * uses in `packages/webapp/src/main/shared/types/desktop.ts`; change both together.
 */

/** Where the editor's API calls go. */
export type BackendMode = 'auto' | 'local' | 'hosted';

/** The backend the running window actually uses. */
export type ActiveBackend = 'local' | 'hosted' | 'custom';

/** URLs the renderer reads synchronously at startup (see `constant.ts` in the webapp). */
export interface DesktopRuntime {
  backendUrl: string;
  agentWsUrl: string;
  activeBackend: ActiveBackend;
  /** Set when local mode was wanted but the app fell back to the hosted backend. */
  fallbackReason?: string;
}

export interface RuntimeInfo extends DesktopRuntime {
  appVersion: string;
  platform: string;
  arch: string;
  electronVersion: string;
  chromeVersion: string;
  isPackaged: boolean;
  backendMode: BackendMode;
  logsDir: string;
}

export type BackendState =
  | 'idle'
  | 'discovering'
  | 'starting'
  | 'ready'
  | 'restarting'
  | 'stopped'
  | 'failed'
  | 'hosted';

export interface BackendStatus {
  state: BackendState;
  activeBackend: ActiveBackend;
  backendUrl: string;
  /** Python executable used for the local backend. */
  pythonPath?: string;
  besserVersion?: string;
  port?: number;
  pid?: number;
  restarts: number;
  /** Human-readable explanation, e.g. why the app is on the hosted backend. */
  message?: string;
  fallbackReason?: string;
}

export interface OpenedProjectFile {
  filePath: string;
  name: string;
  content: string;
}

export interface SaveProjectRequest {
  /** Project id, so a later plain "Save" reuses the path chosen for this project. */
  projectId?: string;
  suggestedName: string;
  content: string;
  /** Always ask for a path, even if this project was saved before. */
  saveAs?: boolean;
}

export interface SaveProjectResult {
  filePath: string;
}

export type MenuCommand = 'new-project' | 'open-project-hub' | 'save-project' | 'save-project-as' | 'export-project';

export type UpdateCheckResult =
  | { status: 'disabled'; reason: string }
  | { status: 'up-to-date'; version: string }
  | { status: 'available'; version: string }
  | { status: 'error'; message: string };

export type Unsubscribe = () => void;

/** `window.besserDesktop`, exposed by `src/preload.ts`. */
export interface BesserDesktopApi {
  readonly isDesktop: true;
  /** Read once by the webapp at module load; reload the window to pick up a change. */
  readonly runtime: DesktopRuntime;
  getRuntimeInfo(): Promise<RuntimeInfo>;
  getAppVersion(): Promise<string>;
  getBackendStatus(): Promise<BackendStatus>;
  onBackendStatus(listener: (status: BackendStatus) => void): Unsubscribe;
  openProjectFile(): Promise<OpenedProjectFile | null>;
  saveProjectFile(request: SaveProjectRequest): Promise<SaveProjectResult | null>;
  revealInFolder(filePath: string): Promise<boolean>;
  /** Files opened from the OS (double-click, argv, File > Open, Open Recent). */
  onOpenProjectFile(listener: (file: OpenedProjectFile) => void): Unsubscribe;
  onMenuCommand(listener: (command: MenuCommand) => void): Unsubscribe;
  checkForUpdates(): Promise<UpdateCheckResult>;
  openSettings(): void;
}

export type BackendModeSetting = BackendMode;

export interface DesktopSettings {
  backendMode: BackendMode;
  /** Explicit Python executable with BESSER installed; empty = discover. */
  pythonPath: string;
  /** A BESSER checkout whose `.venv` holds a Python with BESSER installed. */
  besserCheckoutPath: string;
  /** Modeling-agent WebSocket URL; empty = the hosted default. */
  agentWsUrl: string;
  /** Most recent first. */
  recentFiles: string[];
  checkForUpdatesOnStart: boolean;
}

/** `window.besserSettings`, exposed only to the Settings window by `src/settingsPreload.ts`. */
export interface BesserSettingsApi {
  get(): Promise<{ settings: DesktopSettings; status: BackendStatus; logsDir: string; defaults: DesktopSettings }>;
  save(patch: Partial<DesktopSettings>): Promise<DesktopSettings>;
  pickPython(): Promise<string | null>;
  pickCheckout(): Promise<string | null>;
  restartBackend(): Promise<void>;
  openLogs(): Promise<void>;
  onBackendStatus(listener: (status: BackendStatus) => void): Unsubscribe;
}

/** IPC channel names. One place, so the preloads and main cannot drift. */
export const IPC = {
  runtimeSync: 'besser:runtime-sync',
  rendererReady: 'besser:renderer-ready',
  getRuntimeInfo: 'besser:get-runtime-info',
  getAppVersion: 'besser:get-app-version',
  getBackendStatus: 'besser:get-backend-status',
  backendStatus: 'besser:backend-status',
  openProjectFile: 'besser:open-project-file',
  saveProjectFile: 'besser:save-project-file',
  revealInFolder: 'besser:reveal-in-folder',
  projectFileOpened: 'besser:project-file-opened',
  menuCommand: 'besser:menu-command',
  checkForUpdates: 'besser:check-for-updates',
  openSettings: 'besser:open-settings',
  settingsGet: 'besser:settings-get',
  settingsSave: 'besser:settings-save',
  settingsPickPython: 'besser:settings-pick-python',
  settingsPickCheckout: 'besser:settings-pick-checkout',
  settingsRestartBackend: 'besser:settings-restart-backend',
  settingsOpenLogs: 'besser:settings-open-logs',
} as const;

/** The custom scheme and host the packaged webapp is served from. */
export const APP_SCHEME = 'app';
export const APP_HOST = 'besser';
export const APP_ORIGIN = `${APP_SCHEME}://${APP_HOST}`;
/** Desktop-only pages (settings, about) live on their own host so they get their own CSP. */
export const DESKTOP_PAGES_HOST = 'desktop';
export const DESKTOP_PAGES_ORIGIN = `${APP_SCHEME}://${DESKTOP_PAGES_HOST}`;

/** Project file extension registered with the OS. */
export const PROJECT_FILE_EXTENSION = 'besser';

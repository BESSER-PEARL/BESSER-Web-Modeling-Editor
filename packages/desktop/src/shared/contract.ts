/**
 * The contract between the main process, the preloads and the renderer.
 *
 * This file holds types and string constants only (no Node or Electron import), so the
 * sandboxed preloads can bundle it. The webapp keeps its own narrow copy of the part it
 * uses in `packages/webapp/src/main/shared/types/desktop.ts`; change both together.
 */

/**
 * Where the editor's API calls go.
 * - `auto`: the bundled runtime when the app ships one, else a Python with BESSER, else hosted
 * - `bundled`: only the bundled runtime (falls back to hosted with a warning)
 * - `local`: only the user's own Python with BESSER (falls back to hosted with a warning)
 * - `hosted`: https://editor.besser-pearl.org
 */
export type BackendMode = 'auto' | 'bundled' | 'local' | 'hosted';

/** Where the modeling assistant runs: `auto` = the bundled agent when the app ships one, else hosted. */
export type AssistantMode = 'auto' | 'hosted';

/** The backend the running window actually uses. */
export type ActiveBackend = 'local' | 'hosted' | 'custom';

/** Which runtime serves a local backend. */
export type LocalRuntime = 'bundled' | 'python';

/** The modeling agent the running window talks to. */
export type ActiveAgent = 'local' | 'hosted' | 'custom';

/** LLM providers the modeling agent accepts a key for (its `llm/byok.py` SUPPORTED_PROVIDERS). */
export const LLM_KEY_PROVIDERS = ['openai', 'anthropic', 'mistral', 'nebius'] as const;
export type LlmKeyProvider = (typeof LLM_KEY_PROVIDERS)[number];

/** URLs the renderer reads synchronously at startup (see `constant.ts` in the webapp). */
export interface DesktopRuntime {
  backendUrl: string;
  agentWsUrl: string;
  activeBackend: ActiveBackend;
  /** Set when local mode was wanted but the app fell back to the hosted backend. */
  fallbackReason?: string;
  /** Absent in older contracts: treat as hosted. */
  activeAgent?: ActiveAgent;
  /** Why the assistant cannot work as it is (e.g. the local agent has no API key). */
  assistantNotice?: string;
  /** The notice can offer switching the assistant to the hosted service. */
  canUseHostedAssistant?: boolean;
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

export type SidecarState = 'idle' | 'starting' | 'ready' | 'restarting' | 'stopped' | 'failed';

/** One supervised Python process. */
export interface SidecarStatus {
  name: string;
  state: SidecarState;
  port?: number;
  pid?: number;
  restarts: number;
  message?: string;
}

/** The modeling agent, local or remote. */
export interface AgentStatus {
  activeAgent: ActiveAgent;
  wsUrl: string;
  /** The local agent's process; absent when the assistant is remote. */
  sidecar?: SidecarStatus;
  /** A key is set in Settings for the local agent. */
  keyConfigured: boolean;
  keyProvider?: LlmKeyProvider;
  notice?: string;
}

export interface BackendStatus {
  state: BackendState;
  /** `bundled` or `python` when the backend runs locally. */
  runtime?: LocalRuntime;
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
  agent?: AgentStatus;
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
  /** Switch the assistant to the hosted modeling agent (the window reloads). */
  useHostedAssistant(): void;
}

export type BackendModeSetting = BackendMode;

export interface DesktopSettings {
  backendMode: BackendMode;
  /** Explicit Python executable with BESSER installed; empty = discover. */
  pythonPath: string;
  /** A BESSER checkout whose `.venv` holds a Python with BESSER installed. */
  besserCheckoutPath: string;
  /** Modeling-agent WebSocket URL; empty = the bundled agent, else the hosted one. */
  agentWsUrl: string;
  assistantMode: AssistantMode;
  /** Provider of the key in the key store (the key itself is never in settings.json). */
  llmProvider: LlmKeyProvider;
  /** Most recent first. */
  recentFiles: string[];
  checkForUpdatesOnStart: boolean;
}

/** What Settings may know about the stored key: never the key itself. */
export interface LlmKeyInfo {
  configured: boolean;
  provider?: LlmKeyProvider;
  /** `encrypted` (OS keychain via safeStorage) or `session` (no secure storage: kept in memory only). */
  storage?: 'encrypted' | 'session';
  /** Why the key cannot be saved encrypted, when it cannot. */
  storageWarning?: string;
}

/** Facts about the bundled runtime, for Settings and About. */
export interface BundledRuntimeInfo {
  available: boolean;
  pythonVersion?: string;
  hasAgent?: boolean;
  tensorflow?: boolean;
  dir?: string;
}

/** `window.besserSettings`, exposed only to the Settings window by `src/settingsPreload.ts`. */
export interface BesserSettingsApi {
  get(): Promise<{
    settings: DesktopSettings;
    status: BackendStatus;
    logsDir: string;
    defaults: DesktopSettings;
    llmKey: LlmKeyInfo;
    bundled: BundledRuntimeInfo;
  }>;
  save(patch: Partial<DesktopSettings>): Promise<DesktopSettings>;
  /** Store (encrypted) the key the local agent uses; an empty key clears it. */
  setLlmKey(provider: LlmKeyProvider, key: string): Promise<LlmKeyInfo>;
  clearLlmKey(): Promise<LlmKeyInfo>;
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
  useHostedAssistant: 'besser:use-hosted-assistant',
  settingsSetLlmKey: 'besser:settings-set-llm-key',
  settingsClearLlmKey: 'besser:settings-clear-llm-key',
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

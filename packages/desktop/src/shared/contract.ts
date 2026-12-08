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

/**
 * The colour scheme of the desktop's own windows (Settings, About, splash, dialogs): the OS's
 * (`system`, until the user toggles the editor's theme), or the editor's light / dark theme.
 */
export const APP_THEMES = ['system', 'light', 'dark'] as const;
export type AppTheme = (typeof APP_THEMES)[number];

/** LLM providers the modeling agent accepts a key for (its `llm/byok.py` SUPPORTED_PROVIDERS). */
export const LLM_KEY_PROVIDERS = ['openai', 'anthropic', 'mistral', 'nebius'] as const;
export type LlmKeyProvider = (typeof LLM_KEY_PROVIDERS)[number];

/**
 * What answers the local assistant's LLM calls: the API key in Settings (`api-key`), or an AI
 * command-line tool the user installed and signed in to themselves (`claude-code`, `codex`).
 * The app never signs anyone in and never reads the CLIs' credentials.
 */
export const ASSISTANT_ENGINES = ['api-key', 'claude-code', 'codex'] as const;
export type AssistantEngine = (typeof ASSISTANT_ENGINES)[number];
export type CliEngine = Exclude<AssistantEngine, 'api-key'>;
export const CLI_ENGINES: readonly CliEngine[] = ['claude-code', 'codex'];

/**
 * A CLI engine as detected on this computer.
 * - `disabled`: this build does not offer it (feature flag off)
 * - `not-installed`: no executable found
 * - `needs-sign-in`: installed, its own status command says it is not signed in
 * - `ready`: installed and signed in
 * - `unknown`: installed, but its sign-in status could not be read
 */
export type EngineState = 'disabled' | 'not-installed' | 'needs-sign-in' | 'ready' | 'unknown';

/**
 * A sentence in the app's language: a key of `packages/i18n/<lang>/desktop.json` and its
 * `{{placeholders}}`. A placeholder's value may itself be a key (`{ key }`), e.g. an engine's name.
 * The main process keeps English text beside it for logs and older pages.
 */
export interface DesktopText {
  key: string;
  vars?: Record<string, string | number | { key: string }>;
}

export interface EngineStatus {
  engine: CliEngine;
  /** e.g. "Claude Code (your installed CLI)". */
  label: string;
  state: EngineState;
  /** Absolute path of the executable found. */
  path?: string;
  version?: string;
  /** How the CLI says it is signed in, in words (e.g. "API key"); never a credential. */
  authMethod?: string;
  /** One sentence for Settings, in English. */
  message: string;
  /** The same sentence as a key, which Settings shows in the app's language. */
  text?: DesktopText;
  /** The command the user runs in a terminal to sign in (the app never runs it). */
  signInCommand: string;
  checkedAt: string;
}

/** URLs the renderer reads synchronously at startup (see `constant.ts` in the webapp). */
export interface DesktopRuntime {
  backendUrl: string;
  agentWsUrl: string;
  activeBackend: ActiveBackend;
  /** Set when local mode was wanted but the app fell back to the hosted backend. */
  fallbackReason?: string;
  /** Absent in older contracts: treat as hosted. */
  activeAgent?: ActiveAgent;
  /**
   * Why the assistant cannot work as it is (e.g. the local agent has no API key), in the app's
   * language when the window got it (the main process translates `assistantNoticeText`).
   */
  assistantNotice?: string;
  /** The notice as a key, so the main process can hand it over in the app's current language. */
  assistantNoticeText?: DesktopText;
  /** The notice can offer switching the assistant to the hosted service. */
  canUseHostedAssistant?: boolean;
  /** What answers the local assistant (absent: the API key). */
  assistantEngine?: AssistantEngine;
  /**
   * Per-launch token of the local sidecars (CONTRACTS §1): the editor sends it as the
   * `X-BESSER-Local-Token` header to the local backend and as `token=` to the local agent's
   * WebSocket, never to any other host. Only the editor window gets it; absent when nothing runs
   * locally.
   */
  localToken?: string;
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
  /** What answers the local agent's LLM calls. */
  engine?: AssistantEngine;
  notice?: string;
  /** `notice` as a key, which Settings shows in the app's language. */
  noticeText?: DesktopText;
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
  /**
   * The project this file is already linked to (it was saved to or opened from this path), so
   * the editor switches to it instead of importing a copy. `fileChanged`: the file is not what
   * the app last wrote or read there (edited elsewhere, or no record of its content).
   */
  linkedProject?: { projectId: string; fileChanged: boolean };
}

export interface SaveProjectRequest {
  /** Project id, so a later plain "Save" reuses the path chosen for this project. */
  projectId?: string;
  suggestedName: string;
  content: string;
  /** Always ask for a path, even if this project was saved before. */
  saveAs?: boolean;
  /** The project's content fingerprint (webapp `projectFingerprint`), to tell later edits apart. */
  fingerprint?: string;
}

/** A project the editor imported from a file the app opened: later Saves go to that file. */
export interface ProjectFileAssociation {
  projectId: string;
  filePath: string;
  fingerprint?: string;
}

/** What the app asks the editor before it quits: the projects it has files for. */
export interface UnsavedQuery {
  projects: Array<{ projectId: string; savedFingerprint?: string }>;
}

/** A project whose content differs from its file; `content` is the file to write on Save. */
export interface UnsavedProject {
  projectId: string;
  name: string;
  fingerprint: string;
  content: string;
}

/** Where a project's file is and what was in it when saved or opened. */
export interface ProjectFileRecord {
  path: string;
  savedFingerprint?: string;
  /** SHA-256 of the file as the app last wrote or read it, to tell an edit made elsewhere. */
  fileHash?: string;
}

export interface SaveProjectResult {
  filePath: string;
}

export type MenuCommand = 'new-project' | 'open-project-hub' | 'save-project' | 'save-project-as' | 'export-project';

export type UpdateCheckResult =
  | { status: 'disabled'; reason: string }
  | { status: 'up-to-date'; version: string }
  | { status: 'available'; version: string }
  /** The update source has no desktop release yet (no `latest*.yml`): nothing to update to. */
  | { status: 'no-release'; version: string }
  | { status: 'error'; message: string };

/**
 * The end of a GitHub sign-in in the app's auth window (CONTRACTS §4).
 * - `signed-in`: the backend's session id (and the GitHub login when the backend sent it)
 * - `error`: the OAuth flow's error code (`access_denied`, `invalid_state`, `timeout`, …)
 * - `cancelled`: the user closed the window
 * - `unavailable`: this backend cannot sign in (the local backend without an OAuth app)
 */
export type GitHubSignInResult =
  | { status: 'signed-in'; session: string; username?: string }
  | { status: 'error'; error: string }
  | { status: 'cancelled' }
  | { status: 'unavailable'; reason: 'local-backend-without-oauth-app' };

/** The strings of the desktop's own pages in the app's language (`packages/i18n/<lang>/desktop.json`). */
export interface PageStrings {
  language: string;
  strings: Record<string, string>;
}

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
  /** Remember that `projectId` came from `filePath` (a file the app opened): Save writes there. */
  associateProjectFile(association: ProjectFileAssociation): Promise<boolean>;
  /** Answer the app's question, before it quits, about projects with changes not in their file. */
  onUnsavedQuery(handler: (query: UnsavedQuery) => Promise<UnsavedProject[]> | UnsavedProject[]): Unsubscribe;
  /** Sign in to GitHub against the active backend in the app's auth window. */
  signInWithGitHub(): Promise<GitHubSignInResult>;
  /**
   * The editor signed out of GitHub: forget GitHub's own sign-in in the auth window too (its
   * cookies), so the next sign-in asks for an account instead of reusing the last one.
   */
  signOutOfGitHub(): Promise<void>;
  /** The editor's language changed: the app's own windows and dialogs follow it. */
  setLanguage(language: string): void;
  /** The user switched the editor's theme: the app's own windows follow it (kept across restarts). */
  setTheme(theme: 'light' | 'dark'): void;
  /** The splash page's strings (only answered for the desktop's own pages). */
  pageStrings(): Promise<PageStrings>;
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
  /** What answers the local assistant: the API key, or the user's installed AI CLI. */
  assistantEngine: AssistantEngine;
  /** Model passed to Claude Code (`--model`); empty = the CLI's default. */
  claudeCodeModel: string;
  /** Model passed to Codex (`--model`); empty = the CLI's default. */
  codexModel: string;
  /**
   * Claude Code's configuration directory (`CLAUDE_CONFIG_DIR`) for the CLI only; empty = its
   * default. For a variable set only in a shell profile, which an app started from the Finder,
   * the Start menu or a desktop launcher does not see.
   */
  claudeConfigDir: string;
  /** Codex's home directory (`CODEX_HOME`) for the CLI only; empty = its default. */
  codexHome: string;
  /** The editor's language (it tells the app); empty = the system's. Drives the app's own windows. */
  language: string;
  /** The editor's theme once the user toggled it (it tells the app); `system` until then. */
  theme: AppTheme;
  /** Most recent first. */
  recentFiles: string[];
  /** The `.besser` file of each project saved or opened in the app (most recent first, capped). */
  projectFiles: Record<string, ProjectFileRecord>;
  checkForUpdatesOnStart: boolean;
}

/** What Settings may know about the stored key: never the key itself. */
export interface LlmKeyInfo {
  configured: boolean;
  provider?: LlmKeyProvider;
  /** `encrypted` (OS keychain via safeStorage) or `session` (no secure storage: kept in memory only). */
  storage?: 'encrypted' | 'session';
  /** Why the key cannot be saved encrypted, when it cannot (English). */
  storageWarning?: string;
  /** The same as a key, which Settings shows in the app's language. */
  storageWarningText?: DesktopText;
}

/** Facts about the bundled runtime, for Settings and About. */
export interface BundledRuntimeInfo {
  available: boolean;
  pythonVersion?: string;
  hasAgent?: boolean;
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
    /** The CLI engines this build offers, as last detected. */
    engines: EngineStatus[];
  }>;
  /** The page's strings in the app's language. */
  strings(): Promise<PageStrings>;
  /** Look for the CLI engines again (their own version and status commands; no LLM call). */
  checkEngines(): Promise<EngineStatus[]>;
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
  githubSignIn: 'besser:github-sign-in',
  githubSignOut: 'besser:github-sign-out',
  setLanguage: 'besser:set-language',
  setTheme: 'besser:set-theme',
  pageStrings: 'besser:page-strings',
  associateProjectFile: 'besser:associate-project-file',
  unsavedQuery: 'besser:unsaved-query',
  unsavedReply: 'besser:unsaved-reply',
  settingsSetLlmKey: 'besser:settings-set-llm-key',
  settingsClearLlmKey: 'besser:settings-clear-llm-key',
  settingsGet: 'besser:settings-get',
  settingsSave: 'besser:settings-save',
  settingsPickPython: 'besser:settings-pick-python',
  settingsPickCheckout: 'besser:settings-pick-checkout',
  settingsRestartBackend: 'besser:settings-restart-backend',
  settingsOpenLogs: 'besser:settings-open-logs',
  settingsCheckEngines: 'besser:settings-check-engines',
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

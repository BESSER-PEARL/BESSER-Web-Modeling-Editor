/**
 * The part of the desktop app's preload API (`window.besserDesktop`) the webapp uses. The full
 * contract lives in `packages/desktop/src/shared/contract.ts`; change both together. In a
 * browser `window.besserDesktop` is undefined and every desktop code path is skipped.
 */
export interface DesktopRuntime {
  backendUrl: string;
  agentWsUrl: string;
  activeBackend: 'local' | 'hosted' | 'custom';
  fallbackReason?: string;
  /** The modeling agent: bundled with the app (`local`), the hosted one, or a custom URL. */
  activeAgent?: 'local' | 'hosted' | 'custom';
  /** Why the assistant cannot work as it is, e.g. the local agent has no API key. */
  assistantNotice?: string;
  canUseHostedAssistant?: boolean;
  /** What answers the bundled agent: the API key in Settings, or the user's installed AI CLI. */
  assistantEngine?: 'api-key' | 'claude-code' | 'codex';
  /**
   * Per-launch token of the app's local backend and agent: sent only to those local URLs
   * (`shared/api/localServiceAuth.ts`). Absent when nothing runs locally.
   */
  localToken?: string;
}

export interface DesktopBackendStatus {
  state: string;
  activeBackend: 'local' | 'hosted' | 'custom';
  backendUrl: string;
  message?: string;
  fallbackReason?: string;
}

export interface DesktopProjectFile {
  filePath: string;
  name: string;
  content: string;
  /** The project already linked to this file, and whether the file changed since (absent in older builds). */
  linkedProject?: { projectId: string; fileChanged: boolean };
}

export type DesktopMenuCommand =
  | 'new-project'
  | 'open-project-hub'
  | 'save-project'
  | 'save-project-as'
  | 'export-project';

export interface DesktopUnsavedQuery {
  projects: Array<{ projectId: string; savedFingerprint?: string }>;
}

export interface DesktopUnsavedProject {
  projectId: string;
  name: string;
  fingerprint: string;
  /** The project file to write if the user chooses Save. */
  content: string;
}

/** `GitHubSignInResult` of the desktop contract. */
export type DesktopGitHubSignInResult =
  | { status: 'signed-in'; session: string; username?: string }
  | { status: 'error'; error: string }
  | { status: 'cancelled' }
  | { status: 'unavailable'; reason: string };

export interface BesserDesktopApi {
  readonly isDesktop: true;
  readonly runtime: DesktopRuntime;
  getBackendStatus(): Promise<DesktopBackendStatus>;
  onBackendStatus(listener: (status: DesktopBackendStatus) => void): () => void;
  saveProjectFile(request: {
    projectId?: string;
    suggestedName: string;
    content: string;
    saveAs?: boolean;
    /** `projectFingerprint` of what is written, so the app can tell later edits apart. */
    fingerprint?: string;
  }): Promise<{ filePath: string } | null>;
  /** Later Saves of this project go to the file it was opened from (absent in older builds). */
  associateProjectFile?(association: { projectId: string; filePath: string; fingerprint?: string }): Promise<boolean>;
  /** Before quitting, the app asks which projects differ from their file (absent in older builds). */
  onUnsavedQuery?(handler: (query: DesktopUnsavedQuery) => Promise<DesktopUnsavedProject[]>): () => void;
  onOpenProjectFile(listener: (file: DesktopProjectFile) => void): () => void;
  onMenuCommand(listener: (command: DesktopMenuCommand) => void): () => void;
  openSettings(): void;
  /** Switch the assistant to the hosted service; the window reloads. */
  useHostedAssistant?(): void;
  /** The runtime again, its assistant notice in the app's current language (absent in older builds). */
  getRuntimeInfo?(): Promise<Pick<DesktopRuntime, 'assistantNotice'>>;
  /** The editor's language, which the app's own windows follow (absent in older desktop builds). */
  setLanguage?(language: string): void;
  /** The user switched the editor's theme: the app's own windows follow it (absent in older builds). */
  setTheme?(theme: 'light' | 'dark'): void;
  /** Sign in to GitHub in the app's auth window (absent in older desktop builds). */
  signInWithGitHub?(): Promise<DesktopGitHubSignInResult>;
  /** The editor signed out of GitHub: the app's auth window forgets GitHub's sign-in too (absent in older builds). */
  signOutOfGitHub?(): Promise<void>;
}

/** The desktop API when running inside the BESSER desktop app, else undefined. */
export const getDesktopApi = (): BesserDesktopApi | undefined =>
  typeof window === 'undefined' ? undefined : (window as unknown as { besserDesktop?: BesserDesktopApi }).besserDesktop;

/** True when the assistant talks to the modeling agent bundled with the desktop app. */
export const isBundledDesktopAssistant = (): boolean => getDesktopApi()?.runtime.activeAgent === 'local';

const LOCAL_ENGINE_KEYS = {
  'api-key': 'assistant.welcome.localAgent',
  'claude-code': 'assistant.welcome.localClaudeCode',
  codex: 'assistant.welcome.localCodex',
} as const;

const LANDING_BADGE_KEYS = {
  'api-key': 'project.landing.agent.badgeLocal',
  'claude-code': 'project.landing.agent.badgeLocalClaudeCode',
  codex: 'project.landing.agent.badgeLocalCodex',
} as const;

/** The first-run "Describe it" card's badge: the hosted free tier, or where the bundled agent runs. */
export const landingAgentBadgeKey = (): string => {
  if (!isBundledDesktopAssistant()) return 'project.landing.agent.badge';
  return LANDING_BADGE_KEYS[getDesktopApi()?.runtime.assistantEngine ?? 'api-key'] ?? LANDING_BADGE_KEYS['api-key'];
};

/**
 * The assistant's welcome footer: the hosted free tier, or the bundled agent with the engine
 * that answers it (the user's own API key, Claude Code or Codex).
 */
export const assistantTierKey = (): string => {
  if (!isBundledDesktopAssistant()) return 'assistant.welcome.freeTier';
  return LOCAL_ENGINE_KEYS[getDesktopApi()?.runtime.assistantEngine ?? 'api-key'] ?? LOCAL_ENGINE_KEYS['api-key'];
};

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
}

export type DesktopMenuCommand =
  | 'new-project'
  | 'open-project-hub'
  | 'save-project'
  | 'save-project-as'
  | 'export-project';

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
  }): Promise<{ filePath: string } | null>;
  onOpenProjectFile(listener: (file: DesktopProjectFile) => void): () => void;
  onMenuCommand(listener: (command: DesktopMenuCommand) => void): () => void;
  openSettings(): void;
  /** Switch the assistant to the hosted service; the window reloads. */
  useHostedAssistant?(): void;
}

/** The desktop API when running inside the BESSER desktop app, else undefined. */
export const getDesktopApi = (): BesserDesktopApi | undefined =>
  typeof window === 'undefined' ? undefined : (window as unknown as { besserDesktop?: BesserDesktopApi }).besserDesktop;

/** True when the assistant talks to the modeling agent bundled with the desktop app. */
export const isBundledDesktopAssistant = (): boolean => getDesktopApi()?.runtime.activeAgent === 'local';

/** The assistant's welcome footer: the hosted free tier, or the bundled agent on the user's own key. */
export const assistantTierKey = (): string =>
  isBundledDesktopAssistant() ? 'assistant.welcome.localAgent' : 'assistant.welcome.freeTier';

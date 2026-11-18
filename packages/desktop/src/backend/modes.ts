/**
 * Which backend and which modeling agent the app uses, before anything is started.
 *
 *   backend:  BESSER_DESKTOP_BACKEND_URL → custom
 *             mode hosted                 → hosted
 *             mode auto|bundled + runtime → bundled (the app's own Python)
 *             mode bundled, no runtime    → hosted (with a reason)
 *             mode auto|local             → the user's Python (discovery), else hosted
 *   agent:    agent URL setting / BESSER_DESKTOP_AGENT_WS_URL → custom
 *             assistant mode hosted, or no bundled agent      → hosted
 *             otherwise                                       → the bundled agent
 */
import type { AssistantMode, BackendMode, CliEngine, DesktopText, EngineStatus } from '../shared/contract';
import { english, localize, type DesktopLanguage } from '../i18n/desktopI18n';
import { normalizeHttpUrl, normalizeWsUrl } from './urls';

export interface PlanInput {
  backendMode: BackendMode;
  assistantMode: AssistantMode;
  bundled: { available: boolean; hasAgent: boolean };
  envBackendUrl?: string;
  agentWsSetting?: string;
  envAgentWsUrl?: string;
}

export type BackendPlan =
  | { kind: 'custom'; url: string }
  | { kind: 'hosted'; reason?: string }
  | { kind: 'bundled' }
  | { kind: 'python' };

export type AgentPlan = { kind: 'custom'; url: string } | { kind: 'hosted' } | { kind: 'bundled' };

export interface Plan {
  backend: BackendPlan;
  agent: AgentPlan;
}

export const NO_BUNDLED_RUNTIME =
  'This build of the app has no bundled Python runtime (run scripts/bundle-python.mjs, or pick "Automatic").';

export function resolvePlan(input: PlanInput): Plan {
  const custom = normalizeHttpUrl(input.envBackendUrl);
  let backend: BackendPlan;
  if (custom) backend = { kind: 'custom', url: custom };
  else if (input.backendMode === 'hosted') backend = { kind: 'hosted' };
  else if (input.backendMode !== 'local' && input.bundled.available) backend = { kind: 'bundled' };
  else if (input.backendMode === 'bundled') backend = { kind: 'hosted', reason: NO_BUNDLED_RUNTIME };
  else backend = { kind: 'python' };

  const customAgent = normalizeWsUrl(input.agentWsSetting) ?? normalizeWsUrl(input.envAgentWsUrl);
  let agent: AgentPlan;
  if (customAgent) agent = { kind: 'custom', url: customAgent };
  else if (input.assistantMode === 'hosted' || !input.bundled.available || !input.bundled.hasAgent) agent = { kind: 'hosted' };
  else agent = { kind: 'bundled' };
  return { backend, agent };
}

/** The no-key notice (English; `NEEDS_KEY_TEXT` in the app's language). */
export const NEEDS_KEY_TEXT: DesktopText = { key: 'notices.needsKey' };
export const LOCAL_AGENT_NEEDS_KEY = english(NEEDS_KEY_TEXT);

/** The name of a CLI engine, as a key of desktop.json. */
export const engineLabelText = (engine: CliEngine): { key: string } => ({ key: `engines.${engine}.label` });

/** What the notice says about a CLI engine that cannot answer yet (null: it can, or might). */
export function engineNoticeText(status: EngineStatus): DesktopText | null {
  if (status.state === 'not-installed') {
    return { key: 'notices.engineNotInstalled', vars: { engine: engineLabelText(status.engine) } };
  }
  if (status.state === 'needs-sign-in') {
    return {
      key: 'notices.engineNeedsSignIn',
      vars: { engine: engineLabelText(status.engine), command: status.signInCommand },
    };
  }
  return null;
}

/** `engineNoticeText` in English. */
export function engineNotice(status: EngineStatus): string | null {
  const text = engineNoticeText(status);
  return text ? english(text) : null;
}

export interface AssistantNotice {
  /** English (logs, older pages); each window gets it in the app's language. */
  assistantNotice?: string;
  assistantNoticeText?: DesktopText;
  canUseHostedAssistant?: boolean;
}

/** The notice the editor shows about the assistant, if any. */
export function assistantNotice(options: {
  agent: AgentPlan['kind'];
  keyConfigured: boolean;
  agentFailed?: string;
  /** The CLI engine answering the local agent, when one is chosen. */
  engine?: EngineStatus;
}): AssistantNotice {
  if (options.agent !== 'bundled') return {};
  let text: DesktopText | null = null;
  if (options.agentFailed) text = { key: 'notices.agentStopped', vars: { reason: options.agentFailed } };
  else if (options.engine) text = engineNoticeText(options.engine);
  else if (!options.keyConfigured) text = NEEDS_KEY_TEXT;
  return text ? { assistantNotice: english(text), assistantNoticeText: text, canUseHostedAssistant: true } : {};
}

/** The runtime's notice in `language` (the editor and the pages get it this way). */
export function localizeNotice<T extends AssistantNotice>(runtime: T, language: DesktopLanguage): T {
  return runtime.assistantNoticeText
    ? { ...runtime, assistantNotice: localize(language, runtime.assistantNoticeText) }
    : runtime;
}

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
import type { AssistantMode, BackendMode, EngineStatus } from '../shared/contract';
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

export const LOCAL_AGENT_NEEDS_KEY =
  'The assistant runs on this computer and needs an API key from your LLM provider. Add one in Settings, or use the hosted assistant.';

/** What the notice says about a CLI engine that cannot answer yet (null: it can, or might). */
export function engineNotice(status: EngineStatus): string | null {
  if (status.state === 'not-installed') {
    return `The assistant is set to use ${status.label}, but it was not found on this computer. Install it and sign in, or choose another engine in Settings.`;
  }
  if (status.state === 'needs-sign-in') {
    return `${status.label} is not signed in. Run \`${status.signInCommand}\` in a terminal, then restart the local services (Settings), or choose another engine.`;
  }
  return null;
}

/** The notice the editor shows about the assistant, if any. */
export function assistantNotice(options: {
  agent: AgentPlan['kind'];
  keyConfigured: boolean;
  agentFailed?: string;
  /** The CLI engine answering the local agent, when one is chosen. */
  engine?: EngineStatus;
}): { assistantNotice?: string; canUseHostedAssistant?: boolean } {
  if (options.agent !== 'bundled') return {};
  if (options.agentFailed) {
    return { assistantNotice: `The local assistant stopped: ${options.agentFailed}`, canUseHostedAssistant: true };
  }
  if (options.engine) {
    const notice = engineNotice(options.engine);
    return notice ? { assistantNotice: notice, canUseHostedAssistant: true } : {};
  }
  if (!options.keyConfigured) return { assistantNotice: LOCAL_AGENT_NEEDS_KEY, canUseHostedAssistant: true };
  return {};
}

import { getDesktopApi } from '../../../shared/types/desktop';

/** What the user does about an assistant-engine fault (the desktop app's own AI CLI engine). */
export type EngineAction = 'not-installed' | 'needs-sign-in' | 'rate-limited';
export type EngineName = 'claude-code' | 'codex';

const ACTIONS: readonly EngineAction[] = ['not-installed', 'needs-sign-in', 'rate-limited'];
const ENGINES: readonly EngineName[] = ['claude-code', 'codex'];

/**
 * The engine fault an `agent_error` reports, if any. The agent (protocol 2.2) says it in
 * `engineStatus` / `engine`. An older agent only sends `auth_error` / `rate_limit`: when the
 * desktop app says its local agent runs on a CLI engine, those come from that engine (its
 * message names the cause), not from a missing API key.
 */
export function engineActionFor(payload: {
  errorCode?: unknown;
  message?: unknown;
  engineStatus?: unknown;
  engine?: unknown;
}): { action: EngineAction; engine?: EngineName } | null {
  const engine = ENGINES.includes(payload.engine as EngineName) ? (payload.engine as EngineName) : undefined;
  if (ACTIONS.includes(payload.engineStatus as EngineAction)) {
    return { action: payload.engineStatus as EngineAction, ...(engine ? { engine } : {}) };
  }
  const runtime = getDesktopApi()?.runtime;
  const localEngine = runtime?.activeAgent === 'local' ? runtime.assistantEngine : undefined;
  if (localEngine !== 'claude-code' && localEngine !== 'codex') return null;
  if (payload.errorCode === 'rate_limit') return { action: 'rate-limited', engine: localEngine };
  if (payload.errorCode === 'auth_error') {
    const text = typeof payload.message === 'string' ? payload.message : '';
    return {
      action: /not (?:installed|found)|could not find|no such file/i.test(text) ? 'not-installed' : 'needs-sign-in',
      engine: localEngine,
    };
  }
  return null;
}

export const isEngineAction = (value: unknown): value is EngineAction => ACTIONS.includes(value as EngineAction);

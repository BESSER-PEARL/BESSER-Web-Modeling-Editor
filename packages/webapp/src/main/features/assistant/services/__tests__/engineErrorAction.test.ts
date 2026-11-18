import { afterEach, describe, expect, it } from 'vitest';

import { engineActionFor } from '../engineErrorAction';
import { landingAgentBadgeKey } from '../../../../shared/types/desktop';

const setDesktop = (runtime: Record<string, unknown> | null) => {
  (window as unknown as { besserDesktop?: unknown }).besserDesktop = runtime
    ? { isDesktop: true, runtime: { backendUrl: '', agentWsUrl: '', activeBackend: 'local', ...runtime } }
    : undefined;
};

afterEach(() => setDesktop(null));

describe('engine faults in agent_error', () => {
  it('reads the agent’s engineStatus (protocol 2.2)', () => {
    expect(engineActionFor({ errorCode: 'auth_error', engineStatus: 'needs-sign-in', engine: 'claude-code' })).toEqual({
      action: 'needs-sign-in',
      engine: 'claude-code',
    });
    expect(engineActionFor({ errorCode: 'auth_error', engineStatus: 'not-installed', engine: 'codex' })).toEqual({
      action: 'not-installed',
      engine: 'codex',
    });
    expect(engineActionFor({ errorCode: 'rate_limit', engineStatus: 'rate-limited' })).toEqual({
      action: 'rate-limited',
    });
  });

  it('infers it from an older agent when the desktop agent runs on a CLI engine', () => {
    setDesktop({ activeAgent: 'local', assistantEngine: 'claude-code' });
    expect(
      engineActionFor({ errorCode: 'auth_error', message: 'Claude Code (your installed CLI) is not signed in.' }),
    ).toEqual({
      action: 'needs-sign-in',
      engine: 'claude-code',
    });
    expect(
      engineActionFor({ errorCode: 'auth_error', message: 'Claude Code is not installed on this computer.' }),
    ).toEqual({
      action: 'not-installed',
      engine: 'claude-code',
    });
    expect(engineActionFor({ errorCode: 'rate_limit' })).toEqual({ action: 'rate-limited', engine: 'claude-code' });
    expect(engineActionFor({ errorCode: 'timeout' })).toBeNull();
  });

  it('leaves the API-key paths alone', () => {
    expect(engineActionFor({ errorCode: 'auth_error' })).toBeNull();
    setDesktop({ activeAgent: 'local', assistantEngine: 'api-key' });
    expect(engineActionFor({ errorCode: 'auth_error' })).toBeNull();
    setDesktop({ activeAgent: 'hosted', assistantEngine: 'codex' });
    expect(engineActionFor({ errorCode: 'rate_limit' })).toBeNull();
    expect(engineActionFor({ errorCode: 'auth_error', engineStatus: 'bogus' })).toBeNull();
  });
});

describe('the first-run "Describe it" badge', () => {
  it('says hosted in a browser and where the desktop agent runs', () => {
    expect(landingAgentBadgeKey()).toBe('project.landing.agent.badge');
    setDesktop({ activeAgent: 'local' });
    expect(landingAgentBadgeKey()).toBe('project.landing.agent.badgeLocal');
    setDesktop({ activeAgent: 'local', assistantEngine: 'codex' });
    expect(landingAgentBadgeKey()).toBe('project.landing.agent.badgeLocalCodex');
    setDesktop({ activeAgent: 'hosted', assistantEngine: 'codex' });
    expect(landingAgentBadgeKey()).toBe('project.landing.agent.badge');
  });
});

import { describe, expect, it } from 'vitest';

import {
  createLocalToken,
  LOCAL_TOKEN_HEADER,
  localTokenHeaders,
  withLocalToken,
  withoutLocalToken,
} from '../src/backend/localToken';
import { agentEnv, type BundledRuntime } from '../src/backend/bundledRuntime';
import type { DesktopRuntime } from '../src/shared/contract';

const local: DesktopRuntime = {
  backendUrl: 'http://127.0.0.1:19000/besser_api',
  agentWsUrl: 'ws://127.0.0.1:19010',
  activeBackend: 'local',
  activeAgent: 'local',
};

describe('local token', () => {
  it('is 32 random bytes in hex, new every launch', () => {
    const a = createLocalToken();
    expect(a).toMatch(/^[0-9a-f]{64}$/);
    expect(createLocalToken()).not.toBe(a);
  });

  it('is in the runtime only when a local sidecar is used', () => {
    expect(withLocalToken(local, 't').localToken).toBe('t');
    expect(withLocalToken({ ...local, activeBackend: 'hosted' }, 't').localToken).toBe('t');
    expect(withLocalToken({ ...local, activeAgent: 'hosted', activeBackend: 'hosted' }, 't').localToken).toBeUndefined();
    expect(withLocalToken({ ...local, activeAgent: 'custom', activeBackend: 'custom' }, 't').localToken).toBeUndefined();
    expect(withLocalToken(local, undefined).localToken).toBeUndefined();
  });

  it('is removed from what other windows see', () => {
    expect(withoutLocalToken({ ...local, localToken: 't' })).not.toHaveProperty('localToken');
  });

  it('is sent as the contract header', () => {
    expect(LOCAL_TOKEN_HEADER).toBe('X-BESSER-Local-Token');
    expect(localTokenHeaders('t')).toEqual({ 'X-BESSER-Local-Token': 't' });
    expect(localTokenHeaders(undefined)).toEqual({});
  });

  it('reaches the agent only as this launch set it, never from the shell', () => {
    const runtime: BundledRuntime = {
      dir: '/rt',
      python: '/rt/py',
      pythonVersion: '3.11',
      backendSite: '/rt/b',
      agent: { site: '/rt/a', dir: '/rt/agent', nltkData: null },
      tensorflow: false,
    };
    const base = { BESSER_LOCAL_TOKEN: 'from-the-shell', PATH: '/bin' };
    expect(agentEnv({ base, runtime, dataDir: '/d', key: null, localToken: 'mine' }).BESSER_LOCAL_TOKEN).toBe('mine');
    expect(agentEnv({ base, runtime, dataDir: '/d', key: null })).not.toHaveProperty('BESSER_LOCAL_TOKEN');
  });
});

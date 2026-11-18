import { describe, expect, it } from 'vitest';

import {
  httpAndSocketOrigins,
  localBackendUrl,
  localCorsOrigins,
  normalizeHttpUrl,
  normalizeWsUrl,
  resolveRuntime,
} from '../src/backend/urls';
import { HOSTED_AGENT_WS_URL, HOSTED_BACKEND_URL } from '../src/shared/defaults';

describe('resolveRuntime', () => {
  it('uses the local backend when one was started', () => {
    expect(resolveRuntime({ mode: 'auto', localPort: 19000 })).toEqual({
      backendUrl: 'http://127.0.0.1:19000/besser_api',
      agentWsUrl: HOSTED_AGENT_WS_URL,
      activeBackend: 'local',
    });
  });

  it('falls back to hosted with the reason when no local backend is available', () => {
    expect(resolveRuntime({ mode: 'local', localUnavailableReason: 'no python' })).toEqual({
      backendUrl: HOSTED_BACKEND_URL,
      agentWsUrl: HOSTED_AGENT_WS_URL,
      activeBackend: 'hosted',
      fallbackReason: 'no python',
    });
  });

  it('hosted mode never reports a fallback', () => {
    expect(resolveRuntime({ mode: 'hosted', localPort: 1 })).toEqual({
      backendUrl: HOSTED_BACKEND_URL,
      agentWsUrl: HOSTED_AGENT_WS_URL,
      activeBackend: 'hosted',
    });
  });

  it('an env backend URL wins over every mode', () => {
    const runtime = resolveRuntime({ mode: 'hosted', envBackendUrl: 'http://localhost:9000/besser_api/' });
    expect(runtime).toMatchObject({ backendUrl: 'http://localhost:9000/besser_api', activeBackend: 'custom' });
  });

  it('agent URL: setting, then env, then hosted; invalid values are ignored', () => {
    expect(resolveRuntime({ mode: 'hosted', agentWsSetting: 'ws://localhost:8765' }).agentWsUrl).toBe(
      'ws://localhost:8765',
    );
    expect(resolveRuntime({ mode: 'hosted', envAgentWsUrl: 'wss://agent.example/x' }).agentWsUrl).toBe(
      'wss://agent.example/x',
    );
    expect(resolveRuntime({ mode: 'hosted', agentWsSetting: 'http://not-ws' }).agentWsUrl).toBe(HOSTED_AGENT_WS_URL);
  });
});

describe('URL helpers', () => {
  it('normalises http and ws URLs', () => {
    expect(normalizeHttpUrl('https://x.org/api/')).toBe('https://x.org/api');
    expect(normalizeHttpUrl('ftp://x')).toBeNull();
    expect(normalizeHttpUrl('nonsense')).toBeNull();
    expect(normalizeWsUrl('wss://x.org/agent')).toBe('wss://x.org/agent');
    expect(normalizeWsUrl('https://x.org')).toBeNull();
  });

  it('builds the local backend URL on loopback', () => {
    expect(localBackendUrl(1234)).toBe('http://127.0.0.1:1234/besser_api');
  });

  it('CORS: the packaged app (no dev server) allows app://besser only', () => {
    expect(localCorsOrigins()).toBe('app://besser');
    expect(localCorsOrigins('')).toBe('app://besser');
    expect(localCorsOrigins('not a url')).toBe('app://besser');
    expect(localCorsOrigins('file:///tmp/x')).toBe('app://besser');
  });

  it('CORS: development adds the dev server origin and nothing else', () => {
    expect(localCorsOrigins('http://localhost:5174/').split(',')).toEqual(['app://besser', 'http://localhost:5174']);
    const origins = localCorsOrigins('http://localhost:8080').split(',');
    expect(origins).toEqual(['app://besser', 'http://localhost:8080']);
    expect(origins).not.toContain('https://editor.besser-pearl.org');
    expect(origins).not.toContain('http://localhost:5173');
  });

  it('pairs http and ws origins for CSP', () => {
    expect(httpAndSocketOrigins('https://a.org/besser_api')).toEqual(['https://a.org', 'wss://a.org']);
    expect(httpAndSocketOrigins('wss://a.org/agent')).toEqual(['wss://a.org', 'https://a.org']);
    expect(httpAndSocketOrigins(undefined)).toEqual([]);
  });
});

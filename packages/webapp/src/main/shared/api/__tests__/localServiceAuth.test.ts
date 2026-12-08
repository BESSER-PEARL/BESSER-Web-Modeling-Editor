import { afterEach, describe, expect, it, vi } from 'vitest';

import { LOCAL_TOKEN_HEADER, localTokenFor, localTokenHeaders, withLocalTokenParam } from '../localServiceAuth';
import { getAgentSimulationWebSocketUrl } from '../agentSimulation';
import { ApiClient } from '../api-client';
import { cancelSpecDrivenRun, finishSpecDrivenRun, getSpecDrivenRunEventsPage } from '../specDriven';
import { RUN_PRINCIPAL_HEADER } from '../runPrincipal';
import { finishSpecDrivenUrl, sessionStorageRunPrincipal } from '../../constants/constant';
import type { DesktopRuntime } from '../../types/desktop';

const TOKEN = 'f'.repeat(64);

const setRuntime = (runtime: Partial<DesktopRuntime> | null) => {
  (window as unknown as { besserDesktop?: unknown }).besserDesktop = runtime
    ? {
        isDesktop: true,
        runtime: {
          backendUrl: 'http://127.0.0.1:19000/besser_api',
          agentWsUrl: 'ws://127.0.0.1:19010',
          activeBackend: 'local',
          activeAgent: 'local',
          localToken: TOKEN,
          ...runtime,
        },
      }
    : undefined;
};

afterEach(() => {
  setRuntime(null);
  vi.unstubAllGlobals();
});

describe('the desktop local token', () => {
  it('is sent to the local backend and the local agent only', () => {
    setRuntime({});
    expect(localTokenFor('http://127.0.0.1:19000/besser_api/health')).toBe(TOKEN);
    expect(localTokenFor('ws://127.0.0.1:19000/besser_api/simulation/x/ws')).toBe(TOKEN);
    expect(localTokenFor('ws://127.0.0.1:19010/?user_id=u')).toBe(TOKEN);
    // Another port, another host, the hosted services, GitHub: never.
    expect(localTokenFor('http://127.0.0.1:19001/besser_api')).toBeNull();
    expect(localTokenFor('http://localhost:19000/besser_api')).toBeNull();
    expect(localTokenFor('https://editor.besser-pearl.org/besser_api/health')).toBeNull();
    expect(localTokenFor('wss://editor.besser-pearl.org/agent')).toBeNull();
    expect(localTokenFor('https://api.github.com/user')).toBeNull();
    expect(localTokenFor('not a url')).toBeNull();
  });

  it('is not sent when the service is not this launch’s sidecar', () => {
    setRuntime({ activeBackend: 'hosted', backendUrl: 'https://editor.besser-pearl.org/besser_api' });
    expect(localTokenFor('https://editor.besser-pearl.org/besser_api/x')).toBeNull();
    expect(localTokenFor('ws://127.0.0.1:19010')).toBe(TOKEN);
    setRuntime({ activeAgent: 'hosted', activeBackend: 'custom', backendUrl: 'http://127.0.0.1:9000/besser_api' });
    expect(localTokenFor('http://127.0.0.1:9000/besser_api/x')).toBeNull();
    expect(localTokenFor('ws://127.0.0.1:19010')).toBeNull();
  });

  it('does nothing in a browser or without a token', () => {
    expect(localTokenFor('http://127.0.0.1:19000/besser_api')).toBeNull();
    expect(localTokenHeaders('http://127.0.0.1:19000/besser_api')).toEqual({});
    expect(withLocalTokenParam('ws://127.0.0.1:19010/?user_id=u')).toBe('ws://127.0.0.1:19010/?user_id=u');
    setRuntime({ localToken: undefined });
    expect(localTokenHeaders('http://127.0.0.1:19000/besser_api')).toEqual({});
  });

  it('builds the header and the WebSocket parameter', () => {
    setRuntime({});
    expect(localTokenHeaders('http://127.0.0.1:19000/besser_api/x')).toEqual({ [LOCAL_TOKEN_HEADER]: TOKEN });
    expect(new URL(withLocalTokenParam('ws://127.0.0.1:19010/?user_id=u')).searchParams.get('token')).toBe(TOKEN);
    expect(withLocalTokenParam('wss://editor.besser-pearl.org/agent')).toBe('wss://editor.besser-pearl.org/agent');
    const sim = getAgentSimulationWebSocketUrl('s1', 'http://127.0.0.1:19000/besser_api');
    expect(new URL(sim!).searchParams.get('token')).toBe(TOKEN);
  });

  it('goes out with every apiClient request to the local backend', async () => {
    setRuntime({});
    const fetchMock = vi.fn(async () => new Response('{}', { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    const client = new ApiClient('http://127.0.0.1:19000/besser_api');
    await client.get('/x', { headers: { 'X-GitHub-Session': 's' } });
    await client.upload('/u', new FormData());
    await client.getBlob('/b');
    for (const call of fetchMock.mock.calls as unknown as Array<[string, RequestInit]>) {
      expect(new Headers(call[1].headers).get(LOCAL_TOKEN_HEADER)).toBe(TOKEN);
    }
    expect(
      new Headers((fetchMock.mock.calls[0] as unknown as [string, RequestInit])[1].headers).get('X-GitHub-Session'),
    ).toBe('s');

    fetchMock.mockClear();
    await new ApiClient('https://editor.besser-pearl.org/besser_api').get('/x');
    const headers = new Headers((fetchMock.mock.calls[0] as unknown as [string, RequestInit])[1].headers);
    expect(headers.get(LOCAL_TOKEN_HEADER)).toBeNull();
  });

  it('goes out with the raw Finish now request, and only to the local backend', async () => {
    const fetchMock = vi.fn(async () => new Response('{"status":"finishing"}', { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    const url = finishSpecDrivenUrl('run-1');
    setRuntime({ backendUrl: new URL(url).origin + '/besser_api' });
    expect(await finishSpecDrivenRun('run-1')).toBe(true);
    const [calledUrl, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(calledUrl).toBe(url);
    expect(new Headers(init.headers).get(LOCAL_TOKEN_HEADER)).toBe(TOKEN);

    fetchMock.mockClear();
    setRuntime({ activeBackend: 'hosted' });
    await finishSpecDrivenRun('run-1');
    expect((fetchMock.mock.calls[0] as unknown as [string, RequestInit])[1].headers).toBeUndefined();
  });

  it('goes out next to the run principal on the raw run calls (cancel, finish, events page)', async () => {
    const fetchMock = vi.fn(async () => new Response('{"status":"cancelled"}', { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    window.sessionStorage.setItem(sessionStorageRunPrincipal, 'p'.repeat(43));
    setRuntime({ backendUrl: new URL(finishSpecDrivenUrl('run-1')).origin + '/besser_api' });
    try {
      await cancelSpecDrivenRun('run-1');
      await finishSpecDrivenRun('run-1');
      await getSpecDrivenRunEventsPage('run-1', 0, new AbortController().signal);
      expect(fetchMock).toHaveBeenCalledTimes(3);
      for (const [, init] of fetchMock.mock.calls as unknown as [string, RequestInit][]) {
        const headers = new Headers(init.headers);
        expect(headers.get(LOCAL_TOKEN_HEADER)).toBe(TOKEN);
        expect(headers.get(RUN_PRINCIPAL_HEADER)).toBe('p'.repeat(43));
      }
    } finally {
      window.sessionStorage.removeItem(sessionStorageRunPrincipal);
    }
  });
});

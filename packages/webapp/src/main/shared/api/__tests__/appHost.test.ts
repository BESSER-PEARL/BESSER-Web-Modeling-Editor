/**
 * The test-link client: each call's method, path and header, and the app's key
 * only ever in the `X-App-Key` header, never in a URL.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BACKEND_URL } from '../../constants/constant';
import { createTestApp, getTestAppStatus, redeployTestApp, removeTestApp } from '../appHost';

const KEY = 'f'.repeat(64);
const fetchMock = vi.fn();

beforeEach(() => {
  fetchMock.mockReset();
  fetchMock.mockImplementation(async () => new Response('{}'));
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => vi.unstubAllGlobals());

const lastCall = () => fetchMock.mock.calls[fetchMock.mock.calls.length - 1] as [string, RequestInit];
const headers = (init: RequestInit) => new Headers(init.headers);

describe('appHost', () => {
  it('creates an app with POST /app-host/apps and the project as the body, without a key', async () => {
    await createTestApp({ name: 'shop' });
    const [url, init] = lastCall();
    expect(url).toBe(`${BACKEND_URL}/app-host/apps`);
    expect(init.method).toBe('POST');
    expect(JSON.parse(init.body as string)).toEqual({ name: 'shop' });
    expect(headers(init).has('X-App-Key')).toBe(false);
  });

  it('replaces an app with PUT, the key in X-App-Key only', async () => {
    await redeployTestApp('abc123def456', KEY, { name: 'shop' });
    const [url, init] = lastCall();
    expect(url).toBe(`${BACKEND_URL}/app-host/apps/abc123def456`);
    expect(init.method).toBe('PUT');
    expect(headers(init).get('X-App-Key')).toBe(KEY);
    expect(headers(init).get('Content-Type')).toBe('application/json');
    expect(JSON.parse(init.body as string)).toEqual({ name: 'shop' });
  });

  it('reads the status with GET and removes with DELETE, both with the key header', async () => {
    await getTestAppStatus('abc123def456', KEY);
    expect(lastCall()[0]).toBe(`${BACKEND_URL}/app-host/apps/abc123def456`);
    expect(lastCall()[1].method).toBe('GET');
    expect(headers(lastCall()[1]).get('X-App-Key')).toBe(KEY);

    fetchMock.mockImplementationOnce(async () => new Response(null, { status: 204 }));
    await expect(removeTestApp('abc123def456', KEY)).resolves.toBeUndefined();
    expect(lastCall()[0]).toBe(`${BACKEND_URL}/app-host/apps/abc123def456`);
    expect(lastCall()[1].method).toBe('DELETE');
    expect(headers(lastCall()[1]).get('X-App-Key')).toBe(KEY);
  });

  it('never puts the key in a URL, and encodes the name as one path segment', async () => {
    await redeployTestApp('a/b?c', KEY, {});
    await getTestAppStatus('a/b?c', KEY);
    await removeTestApp('a/b?c', KEY);
    for (const [url] of fetchMock.mock.calls as [string][]) {
      expect(url).not.toContain(KEY);
      expect(url).toBe(`${BACKEND_URL}/app-host/apps/a%2Fb%3Fc`);
    }
  });

  it("rejects with the backend's readable detail", async () => {
    fetchMock.mockImplementationOnce(
      async () => new Response(JSON.stringify({ detail: 'Missing or wrong key for this app.' }), { status: 403 }),
    );
    await expect(getTestAppStatus('abc123def456', 'wrong')).rejects.toMatchObject({
      status: 403,
      message: 'Missing or wrong key for this app.',
    });
  });
});

describe('isAppHostAvailable', () => {
  it('reads app_host from the capabilities, asked once with go_live', async () => {
    vi.resetModules();
    fetchMock.mockImplementation(async () => new Response(JSON.stringify({ go_live: false, app_host: true })));
    const { isAppHostAvailable, isGoLiveAvailable } = await import('../github');
    await expect(isAppHostAvailable()).resolves.toBe(true);
    await expect(isGoLiveAvailable()).resolves.toBe(false);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(lastCall()[0]).toBe(`${BACKEND_URL}/github/app/capabilities`);
  });

  it('is off when the capabilities cannot be read', async () => {
    vi.resetModules();
    fetchMock.mockImplementation(async () => new Response('{}', { status: 500 }));
    const { isAppHostAvailable } = await import('../github');
    await expect(isAppHostAvailable()).resolves.toBe(false);
  });
});

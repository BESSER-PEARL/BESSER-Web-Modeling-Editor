import { afterEach, describe, expect, it, vi } from 'vitest';

/** `constant.ts` read afresh with `VITE_DEV_BACKEND_URL` set to `url` (a dev build, as vitest is). */
async function backendUrl(url: string): Promise<string | undefined> {
  vi.resetModules();
  vi.stubEnv('VITE_DEV_BACKEND_URL', url);
  return (await import('../constant')).BACKEND_URL;
}

describe('BACKEND_URL of a dev build', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  it('is the local backend by default', async () => {
    expect(await backendUrl('')).toBe('http://localhost:9000/besser_api');
  });

  // A preview served to another computer called that computer's own localhost, so validation could not reach the server.
  it('is the backend VITE_DEV_BACKEND_URL names', async () => {
    expect(await backendUrl('https://preview.example.org/besser_api')).toBe('https://preview.example.org/besser_api');
  });
});

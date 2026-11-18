import { describe, expect, it } from 'vitest';

import { DEV_ONLY_ENV, devOnlyEnv, ignoredDevEnv } from '../src/shared/devEnv';

describe('development-only environment variables', () => {
  const env = {
    BESSER_DESKTOP_DEV_SERVER_URL: 'http://evil.example',
    BESSER_DESKTOP_WEBAPP_DIR: '/tmp/other-webapp',
    BESSER_DESKTOP_RUNTIME_DIR: ' ',
  };

  it('are honoured by an unpackaged app', () => {
    expect(devOnlyEnv(env, false, 'BESSER_DESKTOP_DEV_SERVER_URL')).toBe('http://evil.example');
    expect(devOnlyEnv(env, false, 'BESSER_DESKTOP_WEBAPP_DIR')).toBe('/tmp/other-webapp');
    expect(devOnlyEnv(env, false, 'BESSER_DESKTOP_RUNTIME_DIR')).toBeUndefined();
    expect(ignoredDevEnv(env, false)).toEqual([]);
  });

  it('are ignored, and reported, by a packaged app', () => {
    for (const name of DEV_ONLY_ENV) expect(devOnlyEnv(env, true, name)).toBeUndefined();
    expect(ignoredDevEnv(env, true)).toEqual(['BESSER_DESKTOP_DEV_SERVER_URL', 'BESSER_DESKTOP_WEBAPP_DIR']);
  });
});

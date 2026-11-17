import { describe, expect, it } from 'vitest';

import { createUpdater, updatesDisabledReason } from '../src/updates/updates';

const base = { isPackaged: true, isDev: false, env: {}, platform: 'darwin' as NodeJS.Platform };

describe('updatesDisabledReason', () => {
  it('is off in dev and unpackaged runs', () => {
    expect(updatesDisabledReason({ ...base, isDev: true })).toMatch(/development/);
    expect(updatesDisabledReason({ ...base, isPackaged: false })).toMatch(/unpackaged/);
  });

  it('can be turned off by env', () => {
    expect(updatesDisabledReason({ ...base, env: { BESSER_DESKTOP_DISABLE_UPDATES: '1' } })).toMatch(/disabled/);
  });

  it('needs the AppImage or deb on Linux', () => {
    expect(updatesDisabledReason({ ...base, platform: 'linux' })).toMatch(/AppImage/);
    expect(updatesDisabledReason({ ...base, platform: 'linux', env: { APPIMAGE: '/x.AppImage' } })).toBeNull();
    expect(updatesDisabledReason({ ...base, platform: 'linux', linuxPackageType: 'deb\n' })).toBeNull();
  });

  it('is on for packaged macOS/Windows builds', () => {
    expect(updatesDisabledReason(base)).toBeNull();
    expect(updatesDisabledReason({ ...base, platform: 'win32' })).toBeNull();
  });

  it('a disabled updater reports why without loading electron-updater', async () => {
    const updater = createUpdater({ ...base, isDev: true }, () => undefined);
    await expect(updater.check(true)).resolves.toEqual({
      status: 'disabled',
      reason: 'Updates are disabled in development.',
    });
  });
});

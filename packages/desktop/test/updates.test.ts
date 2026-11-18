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

describe('before the first desktop release', () => {
  const fakeUpdater = (error: Error) => {
    const autoUpdater = {
      autoDownload: false,
      autoInstallOnAppQuit: false,
      logger: null as unknown,
      currentVersion: { version: '8.9.4' },
      checkForUpdates: async () => {
        (autoUpdater.logger as { error: (m: unknown) => void }).error(error);
        throw error;
      },
      checkForUpdatesAndNotify: async () => autoUpdater.checkForUpdates(),
    };
    return () => ({ autoUpdater }) as never;
  };

  it('recognises a missing latest*.yml or an empty release list', async () => {
    const { isNoDesktopReleaseError } = await import('../src/updates/updates');
    expect(isNoDesktopReleaseError('Error: Cannot find latest-linux.yml in the latest release artifacts (https://…): HttpError: 404')).toBe(true);
    expect(isNoDesktopReleaseError('Cannot find latest-mac.yml in the latest release artifacts')).toBe(true);
    expect(isNoDesktopReleaseError('No published versions on GitHub')).toBe(true);
    expect(isNoDesktopReleaseError('net::ERR_INTERNET_DISCONNECTED')).toBe(false);
    expect(isNoDesktopReleaseError('sha512 checksum mismatch')).toBe(false);
  });

  it('says so quietly (once, no error line) and reports no-release, not an error', async () => {
    const lines: string[] = [];
    const updater = createUpdater(
      base,
      (m) => lines.push(m),
      fakeUpdater(new Error('Cannot find latest-mac.yml in the latest release artifacts (https://github.com/…): HttpError: 404')),
    );
    await expect(updater.check(false)).resolves.toEqual({ status: 'no-release', version: '8.9.4' });
    await expect(updater.check(true)).resolves.toEqual({ status: 'no-release', version: '8.9.4' });
    expect(lines).toEqual(['No desktop release with update metadata is published yet; nothing to update to.']);
  });

  it('still reports a real failure', async () => {
    const lines: string[] = [];
    const updater = createUpdater(base, (m) => lines.push(m), fakeUpdater(new Error('net::ERR_INTERNET_DISCONNECTED\nstack')));
    await expect(updater.check(true)).resolves.toEqual({ status: 'error', message: 'net::ERR_INTERNET_DISCONNECTED' });
    expect(lines.some((l) => l.startsWith('error:'))).toBe(true);
  });
});

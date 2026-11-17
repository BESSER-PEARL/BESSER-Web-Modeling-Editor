/**
 * Auto-update through electron-updater, from the GitHub releases of
 * BESSER-PEARL/BESSER-Web-Modeling-Editor (the `publish` block of electron-builder.yml, which
 * electron-builder writes into the packaged app as `app-update.yml`).
 * Off in development and in unpackaged runs, where there is nothing to update.
 */
import type { UpdateCheckResult } from '../shared/contract';

export interface UpdateEnvironment {
  isPackaged: boolean;
  isDev: boolean;
  env: NodeJS.ProcessEnv;
  platform: NodeJS.Platform;
  /** Contents of `resources/package-type`, which electron-builder writes for deb/rpm builds. */
  linuxPackageType?: string;
}

/** Null when updates may run, else why not. */
export function updatesDisabledReason(input: UpdateEnvironment): string | null {
  if (input.isDev) return 'Updates are disabled in development.';
  if (!input.isPackaged) return 'Updates are disabled in unpackaged builds.';
  if (input.env.BESSER_DESKTOP_DISABLE_UPDATES === '1')
    return 'Updates are disabled (BESSER_DESKTOP_DISABLE_UPDATES=1).';
  // electron-updater can update an AppImage, but not a binary run from an unpacked folder.
  if (
    input.platform === 'linux' &&
    !input.env.APPIMAGE &&
    !['deb', 'rpm'].includes((input.linuxPackageType ?? '').trim())
  ) {
    return 'Updates on Linux need the AppImage or .deb build.';
  }
  return null;
}

type Logger = (message: string) => void;

export interface Updater {
  check(interactive: boolean): Promise<UpdateCheckResult>;
}

/** Create the updater; electron-updater is only loaded when updates are enabled. */
export function createUpdater(environment: UpdateEnvironment, log: Logger): Updater {
  const disabled = updatesDisabledReason(environment);
  if (disabled) {
    return { check: async () => ({ status: 'disabled', reason: disabled }) };
  }
  const { autoUpdater } = require('electron-updater') as typeof import('electron-updater');
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.logger = {
    info: (m: unknown) => log(String(m)),
    warn: (m: unknown) => log(`warn: ${String(m)}`),
    error: (m: unknown) => log(`error: ${String(m)}`),
    debug: () => undefined,
  };
  return {
    async check(interactive) {
      try {
        const result = interactive ? await autoUpdater.checkForUpdates() : await autoUpdater.checkForUpdatesAndNotify();
        const version = result?.updateInfo?.version;
        if (result && result.isUpdateAvailable && version) return { status: 'available', version };
        return { status: 'up-to-date', version: version ?? autoUpdater.currentVersion.version };
      } catch (error) {
        const full = error instanceof Error ? error.message : String(error);
        log(`update check failed: ${full}`);
        // electron-updater appends headers and a stack; the first line is the useful part.
        return { status: 'error', message: full.split('\n')[0] };
      }
    },
  };
}

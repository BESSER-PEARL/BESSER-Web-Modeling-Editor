import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

/**
 * `electron` is a devDependency of this workspace, so every full install of the monorepo
 * (the Docker image, CI, BESSER's frontend-build) installs it. That is cheap only while the
 * package downloads its binary on first use rather than at install time. If an upgrade brings
 * an install script back, set ELECTRON_SKIP_BINARY_DOWNLOAD=1 wherever the desktop app is not
 * built (README, "Proxies") and update this test.
 */
describe('installing electron', () => {
  it('runs no install script (no binary download during npm install / npm ci)', () => {
    const require = createRequire(import.meta.url);
    const manifest = path.join(path.dirname(require.resolve('electron')), 'package.json');
    const pkg = JSON.parse(fs.readFileSync(manifest, 'utf8')) as { scripts?: Record<string, string> };
    for (const hook of ['preinstall', 'install', 'postinstall']) expect(pkg.scripts?.[hook]).toBeUndefined();

    const lock = JSON.parse(fs.readFileSync(path.join(__dirname, '..', '..', '..', 'package-lock.json'), 'utf8'));
    expect(lock.packages['node_modules/electron'].hasInstallScript).toBeUndefined();
  });
});

import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const root = path.resolve(__dirname, '..');
const builder = fs.readFileSync(path.join(root, 'electron-builder.yml'), 'utf8');

describe('macOS hardened runtime (untested without an Apple identity)', () => {
  it('signs with the entitlements the bundled Python and the microphone need', () => {
    expect(builder).toMatch(/hardenedRuntime: true/);
    expect(builder).toMatch(/entitlements: build-resources\/entitlements\.mac\.plist/);
    expect(builder).toMatch(/entitlementsInherit: build-resources\/entitlements\.mac\.plist/);
    expect(builder).toMatch(/NSMicrophoneUsageDescription:/);
    const plist = fs.readFileSync(path.join(root, 'build-resources', 'entitlements.mac.plist'), 'utf8');
    for (const key of [
      'com.apple.security.cs.allow-jit',
      'com.apple.security.cs.allow-unsigned-executable-memory',
      'com.apple.security.cs.disable-library-validation',
      'com.apple.security.device.audio-input',
    ]) {
      expect(plist).toContain(`<key>${key}</key>`);
    }
    // No App Sandbox: the app starts Python sidecars and user-chosen interpreters.
    expect(plist).not.toContain('com.apple.security.app-sandbox');
  });
});

describe('bundled runtime per target', () => {
  it("ships build/python/<target platform>-<arch>, not the build host's (${platform})", () => {
    expect(builder).not.toMatch(/build\/python\/\$\{platform\}/);
    for (const [section, platform] of [
      ['mac', 'darwin'],
      ['win', 'win32'],
      ['linux', 'linux'],
    ]) {
      const block = builder.split(new RegExp(`^${section}:\\n`, 'm'))[1]?.split(/^\S/m)[0] ?? '';
      expect(block).toContain(`- from: build/python/${platform}-\${arch}\n      to: runtime`);
    }
    expect(builder).toMatch(/^extraResources:\n {2}- from: python\n {4}to: sidecar/m);
  });
});

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

// @ts-expect-error -- plain ESM build script without type declarations
import * as bundle from '../scripts/bundle-python.mjs';

describe('bundle-python: target selection', () => {
  it('maps every shipped platform/arch to a python-build-standalone triple with a pinned SHA-256', () => {
    const cases: Array<[string, string, string]> = [
      ['darwin', 'arm64', 'aarch64-apple-darwin'],
      ['darwin', 'x64', 'x86_64-apple-darwin'],
      ['win32', 'x64', 'x86_64-pc-windows-msvc'],
      ['linux', 'x64', 'x86_64-unknown-linux-gnu'],
    ];
    for (const [platform, arch, triple] of cases) {
      const archive = bundle.pythonArchive(platform, arch);
      expect(archive.triple).toBe(triple);
      expect(archive.sha256).toMatch(/^[0-9a-f]{64}$/);
      expect(archive.fileName).toBe(`cpython-${bundle.PYTHON_VERSION}+${bundle.PBS_RELEASE}-${triple}-install_only_stripped.tar.gz`);
      expect(archive.url).toBe(
        `https://github.com/astral-sh/python-build-standalone/releases/download/${bundle.PBS_RELEASE}/cpython-${bundle.PYTHON_VERSION}%2B${bundle.PBS_RELEASE}-${triple}-install_only_stripped.tar.gz`,
      );
    }
    expect(new Set(Object.values(bundle.PBS_SHA256)).size).toBe(Object.keys(bundle.PBS_SHA256).length);
  });

  it('pins the linux x64 archive to its published checksum', () => {
    expect(bundle.pythonArchive('linux', 'x64').sha256).toBe('91ab434738647ab45d630aaa02e3808bb516239beeb52f7799c12a12d1557a38');
  });

  it('refuses unsupported targets', () => {
    expect(() => bundle.targetTriple('win32', 'arm64')).toThrow(/No bundled Python for win32-arm64/);
    expect(() => bundle.targetTriple('freebsd', 'x64')).toThrow();
  });

  it('knows where the interpreter is in each layout', () => {
    expect(bundle.pythonExecutable('win32')).toBe('python/python.exe');
    expect(bundle.pythonExecutable('darwin')).toBe('python/bin/python3');
    expect(bundle.pipPlatforms('darwin', 'x64')).toEqual(['macosx_13_0_x86_64']);
    expect(bundle.pipPlatforms('darwin', 'arm64')).toEqual(['macosx_13_0_arm64']);
  });

  it("drops an older agent's tensorflow extra of BAF from unlocked requirements", () => {
    const reqs = '# BAF\nbesser-agentic-framework[tensorflow] == 4.5.3\nopenai == 1.93.0\n';
    expect(bundle.agentRequirements(reqs)).toBe('# BAF\nbesser-agentic-framework == 4.5.3\nopenai == 1.93.0\n');
    expect(bundle.agentRequirements('besser-agentic-framework[llms, tensorflow]==4.5.3')).toBe('besser-agentic-framework[llms]==4.5.3');
    const current = 'besser-agentic-framework == 4.5.3\n';
    expect(bundle.agentRequirements(current)).toBe(current);
  });

  it('parses options: platform/arch, sources and refs', () => {
    const options = bundle.parseOptions(['--platform', 'darwin', '--arch', 'x64'], {
      BESSER_SRC: '/src/BESSER',
      AGENT_REF: 'develop',
    });
    expect(options).toMatchObject({ platform: 'darwin', arch: 'x64', release: false, withAgent: true, compile: true });
    expect(options).not.toHaveProperty('withTensorflow');
    expect(options.outDir).toMatch(/build[\\/]python[\\/]darwin-x64$/);
    expect(options.besser).toMatchObject({ src: '/src/BESSER', ref: bundle.DEV_DEFAULT_REFS.besser });
    expect(options.agent).toMatchObject({ src: undefined, ref: 'develop' });
    expect(() => bundle.parseOptions(['--platform', 'sunos'], {})).toThrow();
  });

  it('takes --target-platform <platform>-<arch> as a shorthand, alone', () => {
    const options = bundle.parseOptions(['--target-platform', 'darwin-arm64'], {});
    expect(options).toMatchObject({ platform: 'darwin', arch: 'arm64' });
    expect(options.outDir).toMatch(/build[\\/]python[\\/]darwin-arm64$/);
    expect(() => bundle.parseOptions(['--target-platform', 'darwin'], {})).toThrow(/<platform>-<arch>/);
    expect(() => bundle.parseOptions(['--target-platform', 'win32-arm64'], {})).toThrow(/No bundled Python for win32-arm64/);
    expect(() => bundle.parseOptions(['--target-platform', 'darwin-arm64', '--arch', 'x64'], {})).toThrow(/not both/);
  });

  it('refuses the removed TensorFlow opt-in instead of ignoring it', () => {
    expect(() => bundle.parseOptions(['--with-tensorflow'], {})).toThrow(/--with-tensorflow .*was removed/);
    expect(() => bundle.parseOptions([], { BUNDLE_WITH_TF: '1' })).toThrow(/was removed/);
    expect(() => bundle.parseOptions([], { BUNDLE_WITH_TF: '' })).not.toThrow();
  });
});

describe('bundle-python: source selection', () => {
  const besserSha = 'f5639ec779d0e44ab9e4cbfeffc642236f71e5de';
  const agentSha = 'ee315539fd5746bad5aa9bce089a48aff6e46930';

  it('defaults development builds to the integration branches (React Flow since 9.0.0), not the pre-React Flow releases', () => {
    const sources = bundle.selectSources({});
    expect(sources.besser).toEqual({ src: undefined, repo: 'https://github.com/BESSER-PEARL/BESSER', ref: 'development' });
    expect(sources.agent).toEqual({ src: undefined, repo: 'https://github.com/BESSER-PEARL/modeling-agent', ref: 'develop' });
    expect(Object.values(bundle.DEV_DEFAULT_REFS)).not.toContain('v8.9.4');
    expect(Object.values(bundle.DEV_DEFAULT_REFS)).not.toContain('v8.1.5');
  });

  it('lets development builds use local checkouts or any ref', () => {
    const sources = bundle.selectSources({ BESSER_SRC: '/b', AGENT_REF: 'my-branch' });
    expect(sources.besser.src).toBe('/b');
    expect(sources.agent).toMatchObject({ src: undefined, ref: 'my-branch' });
  });

  it('refuses a release without explicit sources (no implicit default)', () => {
    expect(() => bundle.selectSources({}, { release: true, pins: null })).toThrow(/pinned to a full 40-character commit SHA.*got nothing/);
    expect(() => bundle.selectSources({}, { release: true, pins: { besser: { commit: null }, agent: { commit: null } } })).toThrow(
      /runtime-sources\.json/,
    );
  });

  it('refuses a release with only one of the two refs', () => {
    expect(() => bundle.selectSources({ BESSER_REF: besserSha }, { release: true, pins: null })).toThrow(/AGENT_REF is not/);
    expect(() => bundle.selectSources({ AGENT_REF: agentSha }, { release: true, pins: null })).toThrow(/BESSER_REF is not/);
  });

  it('refuses a release from a moving ref or a local checkout', () => {
    expect(() =>
      bundle.selectSources({ BESSER_REF: 'feature/migration-react-flow-sync', AGENT_REF: agentSha }, { release: true }),
    ).toThrow(/BESSER source pinned to a full 40-character commit SHA/);
    expect(() => bundle.selectSources({ BESSER_REF: besserSha, AGENT_REF: 'v8.1.5' }, { release: true })).toThrow(
      /modeling-agent source pinned/,
    );
    expect(() => bundle.selectSources({ BESSER_SRC: '/b', AGENT_SRC: '/a' }, { release: true })).toThrow(/not local checkouts/);
  });

  it('takes a release from both refs, or else from the pin file', () => {
    const fromEnv = bundle.selectSources({ BESSER_REF: besserSha, AGENT_REF: agentSha }, { release: true, pins: null });
    expect(fromEnv.besser.ref).toBe(besserSha);
    expect(fromEnv.agent.ref).toBe(agentSha);
    const fromPins = bundle.selectSources({}, { release: true, pins: { besser: { commit: besserSha }, agent: { commit: agentSha } } });
    expect(fromPins).toEqual({
      besser: { src: undefined, repo: bundle.SOURCE_REPOS.besser, ref: besserSha },
      agent: { src: undefined, repo: bundle.SOURCE_REPOS.agent, ref: agentSha },
    });
  });

  it('switches to release mode with --release or BUNDLE_RELEASE=1, and checks before doing anything', () => {
    expect(() => bundle.parseOptions(['--release'], {}, null)).toThrow(/commit SHA/);
    expect(() => bundle.parseOptions([], { BUNDLE_RELEASE: '1' }, null)).toThrow(/commit SHA/);
    const options = bundle.parseOptions(['--release', '--check-sources'], { BESSER_REF: besserSha, AGENT_REF: agentSha }, null);
    expect(options).toMatchObject({ release: true, checkSourcesOnly: true });
  });

  it('ships a pin file a release can read (unpinned until reviewed)', () => {
    const pins = bundle.readPins();
    expect(pins).toHaveProperty('besser');
    expect(pins).toHaveProperty('agent');
    for (const name of ['besser', 'agent'] as const) {
      const commit = pins[name].commit;
      expect(commit === null || /^[0-9a-f]{40}$/.test(commit)).toBe(true);
    }
  });

  it('rejects a checkout without the React Flow compatibility marker', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bundle-src-'));
    try {
      expect(() => bundle.checkCompatibility('agent', dir, 'agent@v8.1.5')).toThrow(/predates the React Flow \(v4\) line/);
      fs.mkdirSync(path.join(dir, 'src', 'protocol'), { recursive: true });
      fs.writeFileSync(path.join(dir, bundle.COMPATIBILITY_MARKERS.agent), '');
      expect(() => bundle.checkCompatibility('agent', dir, 'agent@x')).not.toThrow();
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('bundle-python: hash-locked installs (CONTRACTS §3)', () => {
  const has = (...files: string[]) => (p: string) => files.includes(p);

  it('finds the lock at the source root, for both sources', () => {
    expect(bundle.lockFileFor('besser', '/b', { exists: has('/b/requirements-desktop.lock') })).toBe(
      '/b/requirements-desktop.lock',
    );
    expect(bundle.lockFileFor('besser', '/b', { exists: has() })).toBeNull();
    const agentFiles = has('/a/requirements-desktop.lock');
    expect(bundle.lockFileFor('agent', '/a', { exists: agentFiles })).toBe('/a/requirements-desktop.lock');
    // The agent's old TensorFlow lock is never used.
    expect(bundle.lockFileFor('agent', '/a', { exists: has('/a/requirements-desktop-tensorflow.lock') })).toBeNull();
  });

  it('installs from the lock with --require-hashes, then the project without its dependencies', () => {
    expect(bundle.installSteps({ lock: '/b/l.lock', requirements: '/b/req.txt', project: '/b' })).toEqual([
      { args: ['--require-hashes', '--no-deps', '-r', '/b/l.lock'], hashed: true },
      { args: ['--no-deps', '/b'], hashed: false },
    ]);
    expect(bundle.installSteps({ lock: '/a/l.lock', requirements: '/tmp/r.txt' })).toEqual([
      { args: ['--require-hashes', '--no-deps', '-r', '/a/l.lock'], hashed: true },
    ]);
  });

  it('keeps the unhashed requirements when a development source has no lock', () => {
    expect(bundle.installSteps({ lock: null, requirements: '/b/req.txt', project: '/b' })).toEqual([
      { args: ['/b', '-r', '/b/req.txt'], hashed: false },
    ]);
    expect(() => bundle.requireLockForRelease('besser', null, { release: false })).not.toThrow();
  });

  it('a release refuses a source without its lock', () => {
    expect(() => bundle.requireLockForRelease('besser', null, { release: true })).toThrow(/requirements-desktop\.lock/);
    expect(() => bundle.requireLockForRelease('agent', null, { release: true })).toThrow(/requirements-desktop\.lock/);
    expect(() => bundle.requireLockForRelease('agent', '/a/l.lock', { release: true })).not.toThrow();
  });
});

describe('bundle-python: cross builds', () => {
  it('builds a macOS runtime on macOS or Linux, every other target only on its own OS', () => {
    expect(bundle.crossBuildSupported('linux', 'x64', 'linux', 'x64')).toBe(true);
    expect(bundle.crossBuildSupported('darwin', 'arm64', 'linux', 'x64')).toBe(true);
    expect(bundle.crossBuildSupported('darwin', 'arm64', 'linux', 'arm64')).toBe(true);
    expect(bundle.crossBuildSupported('darwin', 'x64', 'darwin', 'arm64')).toBe(true);
    expect(bundle.crossBuildSupported('linux', 'x64', 'darwin', 'arm64')).toBe(false);
    expect(bundle.crossBuildSupported('win32', 'x64', 'linux', 'x64')).toBe(false);
    expect(bundle.crossBuildSupported('darwin', 'arm64', 'win32', 'x64')).toBe(false);
    expect(bundle.crossBuildSupported('darwin', 'arm64', 'linux', 'ppc64')).toBe(false);
  });

  it("describes the target's interpreter for marker evaluation", () => {
    expect(bundle.markerEnvironment('darwin', 'arm64')).toMatchObject({
      sys_platform: 'darwin',
      platform_system: 'Darwin',
      platform_machine: 'arm64',
      os_name: 'posix',
      implementation_name: 'cpython',
      python_version: '3.11',
      python_full_version: bundle.PYTHON_VERSION,
    });
    expect(bundle.markerEnvironment('win32', 'x64')).toMatchObject({ sys_platform: 'win32', os_name: 'nt', platform_machine: 'AMD64' });
    expect(() => bundle.markerEnvironment('sunos', 'x64')).toThrow();
  });

  const lock = [
    '# Generated by `python scripts/lock_desktop.py`.',
    '# Do not edit.',
    'anyio==4.16.0 \\',
    '    --hash=sha256:aaaa \\',
    '    --hash=sha256:bbbb',
    "greenlet==3.5.6 ; platform_machine == 'x86_64' or platform_machine == 'aarch64' \\",
    '    --hash=sha256:cccc',
    "    # via sqlalchemy",
    "watchdog==6.0.0 ; sys_platform != 'darwin' \\",
    '    --hash=sha256:dddd',
    "soupsieve==4.1.1 ; python_full_version >= '3.11.5' \\",
    '    --hash=sha256:eeee \\',
    '    --hash=sha256:ffff',
    '',
  ].join('\n');

  it('parses a hash lock: requirement, marker and every hash per entry', () => {
    expect(bundle.parseLock(lock)).toEqual([
      { requirement: 'anyio==4.16.0', marker: null, hashes: ['sha256:aaaa', 'sha256:bbbb'] },
      { requirement: 'greenlet==3.5.6', marker: "platform_machine == 'x86_64' or platform_machine == 'aarch64'", hashes: ['sha256:cccc'] },
      { requirement: 'watchdog==6.0.0', marker: "sys_platform != 'darwin'", hashes: ['sha256:dddd'] },
      { requirement: 'soupsieve==4.1.1', marker: "python_full_version >= '3.11.5'", hashes: ['sha256:eeee', 'sha256:ffff'] },
    ]);
    expect(() => bundle.parseLock('-e ./local \\\n    --hash=sha256:aa\n')).toThrow(/Unsupported line/);
    expect(() => bundle.parseLock('anyio>=4 \\\n    --hash=sha256:aa\n')).toThrow(/no exact version/);
  });

  it("keeps the entries whose marker holds on the target, without the marker the host's pip would evaluate", () => {
    const onMacArm = (marker: string) => !/x86_64|sys_platform != 'darwin'/.test(marker);
    const result = bundle.lockForTarget(lock, onMacArm);
    expect(result.kept.map((e: { requirement: string }) => e.requirement)).toEqual(['anyio==4.16.0', 'soupsieve==4.1.1']);
    expect(result.dropped.map((e: { requirement: string }) => e.requirement)).toEqual(['greenlet==3.5.6', 'watchdog==6.0.0']);
    expect(result.text).not.toContain(';');
    expect(bundle.parseLock(result.text)).toEqual([
      { requirement: 'anyio==4.16.0', marker: null, hashes: ['sha256:aaaa', 'sha256:bbbb'] },
      { requirement: 'soupsieve==4.1.1', marker: null, hashes: ['sha256:eeee', 'sha256:ffff'] },
    ]);
    expect(() => bundle.lockForTarget('anyio==4.16.0\n', () => true)).toThrow(/no hash for anyio/);
  });

  it("takes NLTK's own dependencies from the agent's lock for the host's downloader", () => {
    const nltkLock = ['nltk==3.10.4 \\', '    --hash=sha256:11', 'Regex==2026.11.18 \\', '    --hash=sha256:22', 'anyio==4.16.0 \\', '    --hash=sha256:33'].join('\n');
    expect(bundle.parseLock(bundle.lockSubset(nltkLock, ['nltk', 'regex']))).toEqual([
      { requirement: 'nltk==3.10.4', marker: null, hashes: ['sha256:11'] },
      { requirement: 'Regex==2026.11.18', marker: null, hashes: ['sha256:22'] },
    ]);
    expect(() => bundle.lockSubset(nltkLock, bundle.NLTK_RUNTIME)).toThrow(/pins no click, defusedxml, joblib, tqdm/);
  });

  it('accepts a source-built package only as a pure-Python wheel', () => {
    const files: Record<string, string> = {
      'site/langdetect-1.0.9.dist-info/WHEEL': 'Wheel-Version: 1.0\nRoot-Is-Purelib: true\nTag: py3-none-any\n',
      'site/langdetect-1.0.9.dist-info/RECORD': 'langdetect/__init__.py,sha256=x,1\n',
      'site/text2num-2.5.0.dist-info/WHEEL': 'Wheel-Version: 1.0\nRoot-Is-Purelib: false\nTag: cp311-cp311-linux_x86_64\n',
      'site/text2num-2.5.0.dist-info/RECORD': 'text_to_num/_native.cpython-311-x86_64-linux-gnu.so,sha256=x,1\n',
    };
    const fake = {
      readdir: () => ['langdetect', 'langdetect-1.0.9.dist-info', 'text2num-2.5.0.dist-info'],
      read: (p: string) => files[p.split(path.sep).join('/')],
    };
    expect(bundle.checkPureWheels('site', ['langdetect', 'not-installed'], fake)).toEqual([]);
    expect(bundle.checkPureWheels('site', ['text2num'], fake)).toEqual([
      'text2num-2.5.0.dist-info: not a pure-Python wheel (cp311-cp311-linux_x86_64)',
    ]);
    files['site/text2num-2.5.0.dist-info/WHEEL'] = 'Root-Is-Purelib: true\nTag: py3-none-any\n';
    expect(bundle.checkPureWheels('site', ['text2num'], fake)).toEqual([
      'text2num-2.5.0.dist-info: installs native code (text_to_num/_native.cpython-311-x86_64-linux-gnu.so)',
    ]);
    expect(bundle.PURE_PYTHON_SDISTS).toEqual(['langdetect', 'text2num']);
  });

  it('finds ELF files left in a macOS runtime', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bundle-elf-'));
    try {
      fs.mkdirSync(path.join(dir, 'sites', 'pkg'), { recursive: true });
      fs.writeFileSync(path.join(dir, 'sites', 'pkg', 'mod.so'), Buffer.from([0x7f, 0x45, 0x4c, 0x46, 2, 1, 1]));
      fs.writeFileSync(path.join(dir, 'sites', 'pkg', 'mac.so'), Buffer.from([0xcf, 0xfa, 0xed, 0xfe, 0x0c, 0, 0, 1]));
      fs.writeFileSync(path.join(dir, 'tiny'), 'x');
      expect(bundle.findElfFiles(dir)).toEqual([path.join(dir, 'sites', 'pkg', 'mod.so')]);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});

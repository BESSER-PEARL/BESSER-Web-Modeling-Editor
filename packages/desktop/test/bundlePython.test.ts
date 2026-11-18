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
    expect(bundle.pipPlatforms('darwin', 'x64')).toEqual(['macosx_11_0_x86_64']);
  });

  it('drops only the tensorflow extra of BAF unless asked', () => {
    const reqs = '# BAF\nbesser-agentic-framework[tensorflow] == 4.5.3\nopenai == 1.93.0\n';
    expect(bundle.agentRequirements(reqs, false)).toBe('# BAF\nbesser-agentic-framework == 4.5.3\nopenai == 1.93.0\n');
    expect(bundle.agentRequirements(reqs, true)).toBe(reqs);
    expect(bundle.agentRequirements('besser-agentic-framework[llms, tensorflow]==4.5.3', false)).toBe('besser-agentic-framework[llms]==4.5.3');
  });

  it('parses options: platform/arch, TensorFlow opt-in, sources and refs', () => {
    const options = bundle.parseOptions(['--platform', 'darwin', '--arch', 'x64', '--with-tensorflow'], {
      BESSER_SRC: '/src/BESSER',
      AGENT_REF: 'develop',
    });
    expect(options).toMatchObject({ platform: 'darwin', arch: 'x64', withTensorflow: true, withAgent: true, compile: true });
    expect(options.outDir).toMatch(/build[\\/]python[\\/]darwin-x64$/);
    expect(options.besser).toMatchObject({ src: '/src/BESSER', ref: bundle.DEFAULT_SOURCES.besser.ref });
    expect(options.agent).toMatchObject({ src: undefined, ref: 'develop' });
    expect(bundle.parseOptions([], { BUNDLE_WITH_TF: '1' }).withTensorflow).toBe(true);
    expect(() => bundle.parseOptions(['--platform', 'sunos'], {})).toThrow();
  });
});

import path from 'node:path';
import { describe, expect, it } from 'vitest';

import {
  agentArgs,
  agentConfigYaml,
  agentEnv,
  backendArgs,
  findBundledRuntime,
  launcherPath,
  loadBundledRuntime,
  runtimeDirCandidates,
} from '../src/backend/bundledRuntime';

const manifest = (patch: Record<string, unknown> = {}) =>
  JSON.stringify({
    schema: 1,
    platform: 'linux',
    arch: 'x64',
    python: { version: '3.11.14' },
    layout: { python: 'python/bin/python3', sites: { backend: 'sites/backend', agent: 'sites/agent' }, agentDir: 'agent', nltkData: 'nltk_data' },
    ...patch,
  });

const fsOf = (files: Record<string, string>) => ({
  exists: (p: string) => Object.keys(files).some((f) => f === p || f.startsWith(p + path.sep)),
  read: (p: string) => {
    if (!(p in files)) throw new Error('ENOENT');
    return files[p];
  },
});

const RT = path.join('/opt', 'rt');
const complete = {
  [path.join(RT, 'runtime.json')]: manifest(),
  [path.join(RT, 'python', 'bin', 'python3')]: '',
  [path.join(RT, 'sites', 'backend', 'besser', '__init__.py')]: '',
  [path.join(RT, 'sites', 'agent', 'baf', '__init__.py')]: '',
  [path.join(RT, 'agent', 'modeling_agent.py')]: '',
};

describe('bundled runtime discovery', () => {
  it('reads the manifest layout', () => {
    const { exists, read } = fsOf(complete);
    expect(loadBundledRuntime(RT, exists, read)).toEqual({
      dir: RT,
      python: path.join(RT, 'python', 'bin', 'python3'),
      pythonVersion: '3.11.14',
      backendSite: path.join(RT, 'sites', 'backend'),
      agent: { site: path.join(RT, 'sites', 'agent'), dir: path.join(RT, 'agent'), nltkData: path.join(RT, 'nltk_data') },
    });
  });

  it('a runtime without the agent still runs the backend', () => {
    const files = { ...complete, [path.join(RT, 'runtime.json')]: manifest({ layout: { python: 'python/bin/python3', sites: { backend: 'sites/backend', agent: null }, agentDir: null, nltkData: null } }) };
    const { exists, read } = fsOf(files);
    expect(loadBundledRuntime(RT, exists, read)?.agent).toBeNull();
  });

  it('missing interpreter, manifest or a broken manifest: no runtime', () => {
    const noPython = { ...complete };
    delete noPython[path.join(RT, 'python', 'bin', 'python3')];
    expect(loadBundledRuntime(RT, fsOf(noPython).exists, fsOf(noPython).read)).toBeNull();
    expect(loadBundledRuntime(RT, () => false, () => '')).toBeNull();
    const broken = { ...complete, [path.join(RT, 'runtime.json')]: '{' };
    expect(loadBundledRuntime(RT, fsOf(broken).exists, fsOf(broken).read)).toBeNull();
  });

  it('looks in resources/runtime when packaged, build/python/<platform>-<arch> in development, the dev override first', () => {
    const base = { resourcesPath: '/app/resources', appRoot: '/src/packages/desktop', platform: 'linux' as const, arch: 'x64', env: {} };
    expect(runtimeDirCandidates({ ...base, isPackaged: true })).toEqual([path.join('/app/resources', 'runtime')]);
    expect(runtimeDirCandidates({ ...base, isPackaged: false })).toEqual([path.join('/src/packages/desktop', 'build', 'python', 'linux-x64')]);
    expect(runtimeDirCandidates({ ...base, isPackaged: false, env: { BESSER_DESKTOP_RUNTIME_DIR: '/custom' } })[0]).toBe(path.resolve('/custom'));
    // A packaged app never runs another Python than the one it ships.
    expect(runtimeDirCandidates({ ...base, isPackaged: true, env: { BESSER_DESKTOP_RUNTIME_DIR: '/custom' } })).toEqual([
      path.join('/app/resources', 'runtime'),
    ]);
    expect(launcherPath({ ...base, isPackaged: true })).toBe(path.join('/app/resources', 'sidecar', 'besser_sidecar.py'));
    expect(launcherPath({ ...base, isPackaged: false })).toBe(path.join('/src/packages/desktop', 'python', 'besser_sidecar.py'));
    const { exists, read } = fsOf(complete);
    expect(findBundledRuntime({ ...base, isPackaged: false, env: { BESSER_DESKTOP_RUNTIME_DIR: RT } }, exists, read)?.dir).toBe(path.resolve(RT));
    expect(findBundledRuntime({ ...base, isPackaged: true, env: { BESSER_DESKTOP_RUNTIME_DIR: RT } }, exists, read)).toBeNull();
  });
});

describe('sidecar command lines', () => {
  const { exists, read } = fsOf(complete);
  const runtime = loadBundledRuntime(RT, exists, read)!;

  it('backend: isolated bundled Python, or the user Python as is', () => {
    expect(backendArgs({ python: { command: runtime.python, prefixArgs: [] }, launcher: '/l.py', port: 19000, site: runtime.backendSite }).args).toEqual([
      '-I', '-u', '-X', 'utf8', '-B', '/l.py', '--secrets-on-stdin', '--site', runtime.backendSite,
      '--module', 'besser.utilities.web_modeling_editor.backend.cli', '--', '--host', '127.0.0.1', '--port', '19000', '--log-level', 'info',
    ]);
    expect(backendArgs({ python: { command: 'py', prefixArgs: ['-3'] }, launcher: '/l.py', port: 1 }).args.slice(0, 5)).toEqual(['-3', '-u', '/l.py', '--secrets-on-stdin', '--module']);
  });

  it('agent: secrets on stdin, the script last, no launcher patches', () => {
    const args = agentArgs(runtime, '/l.py').args;
    expect(args).toContain('--secrets-on-stdin');
    // The agent reads BESSER_DESKTOP_LLM_KEY itself: no launcher monkeypatches any more.
    expect(args).not.toContain('--agent-key');
    expect(args.slice(-2)).toEqual(['--script', path.join(RT, 'agent', 'modeling_agent.py')]);
    // Agent 8.2.0 trains no intent classifier: no lexical stand-in.
    expect(args).not.toContain('--lexical-ic-fallback');
  });

  it("agent env: caches under the profile, the user's shell keys removed, the desktop key passed", () => {
    const env = agentEnv({
      base: { PATH: '/bin', OPENAI_API_KEY: 'from-shell', BESSER_DESKTOP_LLM_KEY: 'stale' },
      runtime,
      dataDir: '/data/agent',
      backendBaseUrl: 'http://127.0.0.1:19000',
      key: null,
    });
    expect(env.OPENAI_API_KEY).toBeUndefined();
    expect(env.BESSER_DESKTOP_LLM_KEY).toBeUndefined();
    expect(env).toMatchObject({
      PATH: '/bin',
      XDG_CACHE_HOME: path.join('/data/agent', 'cache'),
      TIKTOKEN_CACHE_DIR: path.join('/data/agent', 'cache', 'tiktoken'),
      NLTK_DATA: path.join(RT, 'nltk_data'),
      BESSER_BACKEND_URL: 'http://127.0.0.1:19000',
    });
    const keyed = agentEnv({ base: {}, runtime, dataDir: '/d', key: { provider: 'openai', key: 'sk-1' } });
    expect(keyed).toMatchObject({ BESSER_DESKTOP_LLM_PROVIDER: 'openai', BESSER_DESKTOP_LLM_KEY: 'sk-1' });
    // The user's own OpenAI key becomes the agent's server key: the shared-key chat caps stay off.
    expect(keyed.BESSER_AGENT_CHAT_CAP_WINDOW_SECONDS).toBe('0');
  });

  it('agent config.yaml: local host, port, allowed origins, no key', () => {
    const yaml = agentConfigYaml({ port: 19010, origins: ['app://besser', 'http://localhost:8080'], timezone: 'Europe/Luxembourg' });
    expect(yaml).toContain('    host: 127.0.0.1\n    port: 19010\n');
    expect(yaml).toContain('      - "app://besser"\n      - "http://localhost:8080"');
    expect(yaml).toContain('timezone: "Europe/Luxembourg"');
    expect(yaml).toContain('api_key: ""');
  });
});

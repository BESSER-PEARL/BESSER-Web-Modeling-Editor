// Builds the Python runtime the desktop app ships: a relocatable CPython from
// python-build-standalone with the BESSER backend and the modeling agent installed next to it.
//
//   node scripts/bundle-python.mjs [--platform linux|darwin|win32] [--arch x64|arm64] [--release]
//                                  [--with-tensorflow] [--no-agent] [--no-compile] [--keep-pip]
//   node scripts/bundle-python.mjs --release --check-sources   (print the release sources, or fail)
//
// Output: packages/desktop/build/python/<platform>-<arch>/
//   python/          the interpreter (python-build-standalone "install_only_stripped")
//   sites/backend/   BESSER + the editor backend's requirements   (pip --target)
//   sites/agent/     the modeling agent's requirements             (pip --target)
//   agent/           the modeling agent's source tree (modeling_agent.py, src/, patches/, uml_specs/)
//   nltk_data/       the NLTK tokenizers BAF loads at startup (else it downloads them)
//   runtime.json     what was built, from what, and the layout the app reads
//
// The backend and the agent get separate site directories because their pins conflict
// (BAF pins websockets 11, the backend needs websockets >= 15). One interpreter runs both.
//
// Sources. The editor on this line speaks the v4 (React Flow) diagram format and agent protocol 2.x,
// so the backend and the agent must come from their React Flow line too (checked after checkout).
//   Development (default): the React Flow branches (DEV_DEFAULT_REFS), or
//     BESSER_SRC=/path/to/BESSER        AGENT_SRC=/path/to/modeling-agent   (local checkouts)
//     BESSER_REF=<branch|tag|sha>       AGENT_REF=<branch|tag|sha>          (git refs)
//   Release (--release or BUNDLE_RELEASE=1): no default and no local checkout. Both sources must be
//     full commit SHAs, given together as BESSER_REF + AGENT_REF, or else read from the reviewed pin
//     file runtime-sources.json. Anything else fails before anything is downloaded.
// Hash-locked installs (CONTRACTS §3): when a source carries `requirements-desktop.lock` (the agent:
// `requirements-desktop-tensorflow.lock` with --with-tensorflow), its dependencies are installed from it
// with `pip --require-hashes --no-deps`, then BESSER itself from the pinned checkout with `--no-deps`.
// A release (--release) refuses to build without the lock of every source it bundles.
// Other environment variables:
//   BUNDLE_CACHE_DIR    downloads, clones and wheels (default packages/desktop/build/cache)
//   BUNDLE_WITH_TF=1    same as --with-tensorflow
//   PIP_CACHE_DIR       reuse pip's download cache (CI caches it); without it pip caches nothing
//
// TensorFlow is optional and off by default. The modeling agent 8.2.0 and later gives no state an
// intent, so BAF builds and trains no intent classifier and nothing imports TensorFlow; it only matters
// for an older agent (whose start it slows by minutes). See packages/desktop/README.md.
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const desktopRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** python-build-standalone release and CPython version the app ships. */
export const PBS_RELEASE = '20251014';
export const PYTHON_VERSION = '3.11.14';
export const PBS_BASE_URL = 'https://github.com/astral-sh/python-build-standalone/releases/download';

/** SHA-256 of each archive, from the release's SHA256SUMS. */
export const PBS_SHA256 = {
  'aarch64-apple-darwin': 'cd54cc868a9b1056fbd4654509431f402f0365329618e2583b60c82f73da4e56',
  'x86_64-apple-darwin': 'a1eb602d2bbbfdbba005c54334b33779de8e0f2225f1d5e03c7a1e3e95cb822e',
  'x86_64-pc-windows-msvc': 'c2a7b0bb86eb9f1cc094a01bdabef7ddc77f89f8e45161fa7819f2b4a7ba7bc1',
  'x86_64-unknown-linux-gnu': '91ab434738647ab45d630aaa02e3808bb516239beeb52f7799c12a12d1557a38',
  'aarch64-unknown-linux-gnu': 'b59afc432a64df8fdcfeab5bca98e66c7272cd3e6bc3611b9b48996f714ae15a',
};

/** Where the sources come from when no local checkout is given. */
export const SOURCE_REPOS = {
  besser: 'https://github.com/BESSER-PEARL/BESSER',
  agent: 'https://github.com/BESSER-PEARL/modeling-agent',
};

/**
 * Development defaults: the React Flow (v4) branches this editor talks to. Branches move, so a
 * release never uses them (see selectSources).
 */
export const DEV_DEFAULT_REFS = {
  besser: 'feature/migration-react-flow-sync',
  agent: 'feature/react-flow-v4-context',
};

/** The reviewed release pins: `{ "besser": { "commit": "<sha>" }, "agent": { "commit": "<sha>" } }`. */
export const PIN_FILE = path.join(desktopRoot, 'runtime-sources.json');

/**
 * A file each source must contain to match this editor: BESSER's v4 diagram contract (its
 * json_to_buml converters read React Flow nodes/edges) and the agent's v4 boundary normaliser.
 * Releases older than the React Flow line (BESSER v8.9.4, agent v8.1.5) lack them.
 */
export const COMPATIBILITY_MARKERS = {
  besser: 'docs/source/migrations/uml-v4-shape.md',
  agent: 'src/protocol/v4_to_v3.py',
};

const COMMIT_SHA = /^[0-9a-f]{40}$/;
const LABELS = { besser: 'BESSER', agent: 'modeling-agent' };

/**
 * The backend and agent sources to bundle.
 * - Development: a local checkout (`*_SRC`), else `*_REF`, else the React Flow branch.
 * - Release: both refs explicit and full commit SHAs, from the environment (both or neither) or
 *   from the pin file; never a default, a moving ref or a local checkout. Throws otherwise.
 */
export function selectSources(env, { release = false, pins = null } = {}) {
  if (!release) {
    const dev = (name, prefix) => ({ src: env[`${prefix}_SRC`] || undefined, repo: SOURCE_REPOS[name], ref: env[`${prefix}_REF`] || DEV_DEFAULT_REFS[name] });
    return { besser: dev('besser', 'BESSER'), agent: dev('agent', 'AGENT') };
  }
  if (env.BESSER_SRC || env.AGENT_SRC) {
    throw new Error('A release bundle is built from pinned commits, not local checkouts: unset BESSER_SRC and AGENT_SRC.');
  }
  let refs;
  let origin;
  if (env.BESSER_REF && env.AGENT_REF) {
    refs = { besser: env.BESSER_REF, agent: env.AGENT_REF };
    origin = 'BESSER_REF / AGENT_REF';
  } else if (env.BESSER_REF || env.AGENT_REF) {
    throw new Error(
      `A release needs both sources from the same place: ${env.BESSER_REF ? 'BESSER_REF' : 'AGENT_REF'} is set but ` +
        `${env.BESSER_REF ? 'AGENT_REF' : 'BESSER_REF'} is not. Set both, or neither to use ${path.basename(PIN_FILE)}.`,
    );
  } else {
    refs = { besser: pins?.besser?.commit, agent: pins?.agent?.commit };
    origin = path.basename(PIN_FILE);
  }
  for (const name of ['besser', 'agent']) {
    if (typeof refs[name] !== 'string' || !COMMIT_SHA.test(refs[name])) {
      throw new Error(
        `A release bundle needs the ${LABELS[name]} source pinned to a full 40-character commit SHA (from ${origin}); ` +
          `got ${refs[name] ? JSON.stringify(refs[name]) : 'nothing'}. Pin the reviewed BESSER and modeling-agent commits ` +
          'of the React Flow line that match this editor (v4 diagrams, agent protocol 2.x), as BESSER_REF and ' +
          `AGENT_REF or in packages/desktop/${path.basename(PIN_FILE)}.`,
      );
    }
  }
  return {
    besser: { src: undefined, repo: SOURCE_REPOS.besser, ref: refs.besser },
    agent: { src: undefined, repo: SOURCE_REPOS.agent, ref: refs.agent },
  };
}

/** The pin file's contents, or null when it does not exist. */
export function readPins(file = PIN_FILE) {
  if (!fs.existsSync(file)) return null;
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

/** Throws unless the checked-out source carries its compatibility marker. */
export function checkCompatibility(name, dir, label) {
  const marker = COMPATIBILITY_MARKERS[name];
  if (!fs.existsSync(path.join(dir, marker))) {
    throw new Error(
      `${LABELS[name]} source ${label} does not match this editor: it has no ${marker}, so it predates the ` +
        'React Flow (v4) line. Use a ref from that line (see DEV_DEFAULT_REFS in bundle-python.mjs).',
    );
  }
}

const TRIPLES = {
  'darwin-arm64': 'aarch64-apple-darwin',
  'darwin-x64': 'x86_64-apple-darwin',
  'win32-x64': 'x86_64-pc-windows-msvc',
  'linux-x64': 'x86_64-unknown-linux-gnu',
  'linux-arm64': 'aarch64-unknown-linux-gnu',
};

/** pip `--platform` tags for installing another architecture's wheels (macOS x64 on arm64). */
const PIP_PLATFORMS = {
  'darwin-arm64': ['macosx_11_0_arm64'],
  'darwin-x64': ['macosx_11_0_x86_64'],
  'win32-x64': ['win_amd64'],
  'linux-x64': ['manylinux_2_28_x86_64'],
  'linux-arm64': ['manylinux_2_28_aarch64'],
};

/** The python-build-standalone target triple for a Node platform/arch, or throws. */
export function targetTriple(platform, arch) {
  const triple = TRIPLES[`${platform}-${arch}`];
  if (!triple) {
    throw new Error(`No bundled Python for ${platform}-${arch}. Supported: ${Object.keys(TRIPLES).join(', ')}`);
  }
  return triple;
}

/** Archive name, URL and SHA-256 for a platform/arch. */
export function pythonArchive(platform, arch) {
  const triple = targetTriple(platform, arch);
  const fileName = `cpython-${PYTHON_VERSION}+${PBS_RELEASE}-${triple}-install_only_stripped.tar.gz`;
  return {
    triple,
    fileName,
    url: `${PBS_BASE_URL}/${PBS_RELEASE}/${encodeURIComponent(fileName)}`,
    sha256: PBS_SHA256[triple],
  };
}

/** Interpreter path inside the extracted `python/` directory. */
export function pythonExecutable(platform) {
  return platform === 'win32' ? 'python/python.exe' : 'python/bin/python3';
}

export function pipPlatforms(platform, arch) {
  return PIP_PLATFORMS[`${platform}-${arch}`] ?? [];
}

/**
 * The agent's requirements with or without TensorFlow: the `[tensorflow]` extra of
 * besser-agentic-framework is dropped unless asked for. Other lines stay as they are.
 */
export function agentRequirements(text, withTensorflow) {
  if (withTensorflow) return text;
  return text
    .split(/\r?\n/)
    .map((line) => line.replace(/^(\s*besser-agentic-framework)\[([^\]]*)\]/i, (_m, name, extras) => {
      const kept = extras
        .split(',')
        .map((e) => e.trim())
        .filter((e) => e && e.toLowerCase() !== 'tensorflow');
      return kept.length ? `${name}[${kept.join(',')}]` : name;
    }))
    .join('\n');
}

/** The hash-carrying lock files each source repository commits at its root. */
export const LOCK_FILE = 'requirements-desktop.lock';
export const LOCK_FILE_TENSORFLOW = 'requirements-desktop-tensorflow.lock';

/** The lock to install `name`'s dependencies from, or null when the checkout has none. */
export function lockFileFor(name, dir, { withTensorflow = false, exists = fs.existsSync } = {}) {
  const file = name === 'agent' && withTensorflow ? LOCK_FILE_TENSORFLOW : LOCK_FILE;
  const full = path.join(dir, file);
  return exists(full) ? full : null;
}

/** A release must install every bundled source from its lock: fail before pip runs. */
export function requireLockForRelease(name, lock, { release, withTensorflow = false }) {
  if (lock || !release) return;
  const file = name === 'agent' && withTensorflow ? LOCK_FILE_TENSORFLOW : LOCK_FILE;
  throw new Error(
    `A release bundle installs from hash-locked requirements, but the pinned ${LABELS[name]} commit has no ${file} ` +
      `at its root. Pin a commit that carries it (runtime-sources.json), or build without --release for development.`,
  );
}

/**
 * The pip install steps for one site directory. With a lock: the dependencies from the lock with
 * `--require-hashes --no-deps` (every file pip downloads must match a hash in it), then the
 * project itself (BESSER; the agent is not pip-installed) with `--no-deps`. Without one: the
 * project's own unhashed requirements, as before. `hashed` tells the caller which step must not
 * use a locally built wheelhouse (its wheels would not match the lock's hashes).
 */
export function installSteps({ lock, requirements, project }) {
  if (lock) {
    const steps = [{ args: ['--require-hashes', '--no-deps', '-r', lock], hashed: true }];
    if (project) steps.push({ args: ['--no-deps', project], hashed: false });
    return steps;
  }
  return [{ args: [...(project ? [project] : []), '-r', requirements], hashed: false }];
}

/** Parses argv + env into options. `pins` defaults to the pin file (read only for a release). */
export function parseOptions(argv, env = process.env, pins) {
  const flag = (name) => argv.includes(`--${name}`);
  const value = (name) => {
    const i = argv.indexOf(`--${name}`);
    return i >= 0 ? argv[i + 1] : undefined;
  };
  const platform = value('platform') ?? process.platform;
  const arch = value('arch') ?? process.arch;
  targetTriple(platform, arch);
  const release = flag('release') || env.BUNDLE_RELEASE === '1';
  const sources = selectSources(env, { release, pins: release ? (pins === undefined ? readPins() : pins) : null });
  return {
    platform,
    arch,
    release,
    checkSourcesOnly: flag('check-sources'),
    withTensorflow: flag('with-tensorflow') || env.BUNDLE_WITH_TF === '1',
    withAgent: !flag('no-agent'),
    compile: !flag('no-compile'),
    keepPip: flag('keep-pip'),
    cacheDir: path.resolve(env.BUNDLE_CACHE_DIR || path.join(desktopRoot, 'build', 'cache')),
    outDir: path.resolve(value('out') ?? path.join(desktopRoot, 'build', 'python', `${platform}-${arch}`)),
    besser: sources.besser,
    agent: sources.agent,
  };
}

// --- side effects -------------------------------------------------------------------------

const log = (message) => console.log(`[bundle-python] ${message}`);

function run(command, args, options = {}) {
  log(`$ ${[command, ...args].join(' ')}`);
  const result = spawnSync(command, args, { stdio: 'inherit', ...options });
  if (result.error) throw result.error;
  if (result.status !== 0 && !options.allowFailure) {
    throw new Error(`${command} exited with ${result.status}`);
  }
  return result;
}

const sha256File = (file) => createHash('sha256').update(fs.readFileSync(file)).digest('hex');

async function download(url, dest, sha256) {
  if (fs.existsSync(dest) && sha256File(dest) === sha256) {
    log(`cached ${path.basename(dest)}`);
    return;
  }
  log(`downloading ${url}`);
  const response = await fetch(url, { redirect: 'follow' });
  if (!response.ok) throw new Error(`GET ${url}: HTTP ${response.status}`);
  const tmp = `${dest}.part`;
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.writeFileSync(tmp, Buffer.from(await response.arrayBuffer()));
  const actual = sha256File(tmp);
  if (actual !== sha256) {
    fs.rmSync(tmp, { force: true });
    throw new Error(`SHA-256 mismatch for ${path.basename(dest)}: expected ${sha256}, got ${actual}`);
  }
  fs.renameSync(tmp, dest);
}

/** Download (cached, verified) and extract a python-build-standalone build into `dir/python`. */
async function extractPython(platform, arch, cacheDir, dir) {
  const archive = pythonArchive(platform, arch);
  const file = path.join(cacheDir, 'python', archive.fileName);
  await download(archive.url, file, archive.sha256);
  fs.mkdirSync(dir, { recursive: true });
  run('tar', ['-xzf', file, '-C', dir]);
  return path.join(dir, pythonExecutable(platform));
}

/**
 * A local checkout as is, or a shallow checkout of `repo@ref` in the cache: a commit SHA is fetched
 * by itself and reused from the cache; a branch or tag is cloned afresh (it may have moved).
 * Either way the source must match this editor (checkCompatibility).
 */
function resolveSource(name, source, cacheDir) {
  if (source.src) {
    const dir = path.resolve(source.src);
    if (!fs.existsSync(dir)) throw new Error(`${name} source ${dir} does not exist`);
    const ref = gitDescribe(dir);
    const label = `${dir}${ref ? ` (${ref})` : ''}`;
    checkCompatibility(name, dir, label);
    return { dir, label, ref, commit: gitHead(dir) };
  }
  const dir = path.join(cacheDir, 'src', `${name}-${source.ref.replace(/[^\w.-]/g, '_')}`);
  const isCommit = COMMIT_SHA.test(source.ref);
  if (!isCommit || gitHead(dir) !== source.ref) {
    fs.rmSync(dir, { recursive: true, force: true });
    if (isCommit) {
      run('git', ['init', '--quiet', dir]);
      run('git', ['-C', dir, 'fetch', '--quiet', '--depth', '1', source.repo, source.ref]);
      run('git', ['-C', dir, 'checkout', '--quiet', '--detach', 'FETCH_HEAD']);
    } else {
      run('git', ['clone', '--depth', '1', '--branch', source.ref, source.repo, dir]);
    }
  }
  const label = `${source.repo}@${source.ref}`;
  checkCompatibility(name, dir, label);
  return { dir, label, ref: source.ref, commit: gitHead(dir) };
}

function gitHead(dir) {
  if (!fs.existsSync(path.join(dir, '.git'))) return undefined;
  const result = spawnSync('git', ['-C', dir, 'rev-parse', 'HEAD'], { encoding: 'utf8' });
  return result.status === 0 ? result.stdout.trim() : undefined;
}

function gitDescribe(dir) {
  const result = spawnSync('git', ['-C', dir, 'describe', '--tags', '--always', '--dirty'], { encoding: 'utf8' });
  return result.status === 0 ? result.stdout.trim() : undefined;
}

/** Copy the agent's runtime files (not its tests, docs or caches). */
function copyAgentTree(src, dest) {
  const keep = ['modeling_agent.py', 'requirements.txt', 'pyproject.toml', 'config_example.yaml', 'LICENSE.md', 'src', 'patches', 'uml_specs'];
  fs.mkdirSync(dest, { recursive: true });
  for (const entry of keep) {
    const from = path.join(src, entry);
    if (!fs.existsSync(from)) continue;
    fs.cpSync(from, path.join(dest, entry), {
      recursive: true,
      filter: (p) => !/(^|[\\/])(__pycache__|\.pytest_cache|\.ruff_cache)([\\/]|$)/.test(p) && !p.endsWith('.pyc'),
    });
  }
}

/** pip keeps no cache unless PIP_CACHE_DIR names one (CI restores it between runs). */
const pipCacheArgs = () => (process.env.PIP_CACHE_DIR ? ['--cache-dir', process.env.PIP_CACHE_DIR] : ['--no-cache-dir']);

function pipInstall(toolPython, target, args, cross) {
  const base = [
    '-I', '-m', 'pip', 'install', '--disable-pip-version-check', '--no-input', '--no-warn-script-location',
    '--target', target, ...pipCacheArgs(),
  ];
  if (cross) {
    // Another architecture's wheels: binary only, pure-Python sdists were prebuilt into the wheelhouse
    // (not for a hash-locked step: locally built wheels never match the lock's hashes).
    base.push('--only-binary=:all:', '--implementation', 'cp', '--python-version', PYTHON_VERSION.split('.').slice(0, 2).join('.'),
      '--abi', `cp${PYTHON_VERSION.split('.').slice(0, 2).join('')}`);
    if (cross.wheelhouse) base.push('--find-links', cross.wheelhouse);
    for (const tag of cross.platforms) base.push('--platform', tag);
  }
  run(toolPython, [...base, ...args]);
}

/** Run `installSteps` into `target`; `crossFor(args)` prepares the wheelhouse of an unhashed step. */
function installSite(toolPython, target, steps, crossFor, crossProjectArgs) {
  for (const step of steps) {
    if (!crossFor) {
      pipInstall(toolPython, target, step.args);
    } else if (step.hashed) {
      pipInstall(toolPython, target, step.args, { platforms: crossFor.platforms });
    } else {
      const wheelhouse = crossFor.prepare(step.args);
      pipInstall(toolPython, target, crossProjectArgs(step.args), { wheelhouse, platforms: crossFor.platforms });
    }
  }
}

/** Size of a directory in bytes. */
export function dirSize(dir) {
  let total = 0;
  const stack = [dir];
  while (stack.length) {
    const current = stack.pop();
    let entries;
    try {
      entries = fs.readdirSync(current, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) stack.push(full);
      else if (entry.isFile()) total += fs.statSync(full).size;
    }
  }
  return total;
}

const mb = (bytes) => `${(bytes / 1024 / 1024).toFixed(1)} MB`;

/** Remove what a runtime never needs. Returns the bytes freed. */
function prune(outDir, platform, keepPip) {
  const before = dirSize(outDir);
  const rm = (p) => fs.rmSync(p, { recursive: true, force: true });
  const py = path.join(outDir, 'python');
  const stdlib = platform === 'win32' ? path.join(py, 'Lib') : path.join(py, 'lib', `python${PYTHON_VERSION.split('.').slice(0, 2).join('.')}`);
  // Interpreter: headers, static libs, the stdlib test suite, Tk/IDLE, ensurepip.
  for (const p of ['include', 'share', 'libs', 'tcl']) rm(path.join(py, p));
  for (const p of ['test', 'idlelib', 'tkinter', 'turtledemo', 'ensurepip', 'lib2to3/tests', 'unittest/test']) rm(path.join(stdlib, p));
  for (const dir of [path.join(py, 'lib'), path.join(py, 'DLLs'), stdlib, path.join(stdlib, 'lib-dynload')]) {
    if (!fs.existsSync(dir)) continue;
    for (const name of fs.readdirSync(dir)) {
      if (/^(tcl|tk|itcl|thread)\d|^lib(tcl|tk)|^_tkinter|^tcl\d+t?\.dll$|^tk\d+t?\.dll$|\.a$/i.test(name)) rm(path.join(dir, name));
      if (/^config-\d/.test(name)) {
        for (const f of fs.readdirSync(path.join(dir, name))) if (f.endsWith('.a')) rm(path.join(dir, name, f));
      }
    }
  }
  if (!keepPip) {
    const site = path.join(stdlib, 'site-packages');
    if (fs.existsSync(site)) for (const name of fs.readdirSync(site)) if (/^pip([-.]|$)/.test(name)) rm(path.join(site, name));
    rm(path.join(py, 'bin', 'pip'));
    rm(path.join(py, 'bin', 'pip3'));
    for (const f of fs.existsSync(path.join(py, 'bin')) ? fs.readdirSync(path.join(py, 'bin')) : []) if (/^pip3\.\d+$/.test(f)) rm(path.join(py, 'bin', f));
    rm(path.join(py, 'Scripts'));
  }
  // Installed packages: caches, test suites, C sources and headers, console scripts.
  const walk = (dir, depth) => {
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (entry.name === '__pycache__' || entry.name === '.pytest_cache') {
          rm(full);
          continue;
        }
        // Test suites, except inside packages that import their own test helpers.
        if ((entry.name === 'tests' || entry.name === 'testing_data') && depth > 0 && !/[\\/](tensorflow|keras|numpy[\\/]testing)[\\/]/.test(full + path.sep)) {
          rm(full);
          continue;
        }
        if (entry.name === 'include' && /[\\/](numpy|pyarrow|tensorflow|grpc_tools|pygit2)[\\/]/.test(full)) {
          rm(full);
          continue;
        }
        walk(full, depth + 1);
      } else if (/\.(pyx|pxd|pxi|c|cc|cpp|h|hpp)$/.test(entry.name)) {
        rm(full);
      }
    }
  };
  for (const site of ['backend', 'agent']) {
    const dir = path.join(outDir, 'sites', site);
    if (!fs.existsSync(dir)) continue;
    rm(path.join(dir, 'bin'));
    walk(dir, 0);
  }
  walk(stdlib, 0);
  return before - dirSize(outDir);
}

function largestEntries(dir, count) {
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir, { withFileTypes: true })
    .filter((e) => e.isDirectory() && !e.name.endsWith('.dist-info'))
    .map((e) => ({ name: e.name, bytes: dirSize(path.join(dir, e.name)) }))
    .sort((a, b) => b.bytes - a.bytes)
    .slice(0, count);
}

async function main() {
  const options = parseOptions(process.argv.slice(2));
  const { platform, arch, outDir, cacheDir } = options;
  const describe = (s) => (s.src ? s.src : `${s.repo}@${s.ref}`);
  log(`${options.release ? 'release' : 'development'} sources: BESSER ${describe(options.besser)}, agent ${describe(options.agent)}`);
  if (options.checkSourcesOnly) return;
  const hostPlatform = process.platform;
  const hostArch = process.arch;
  const cross = platform !== hostPlatform || arch !== hostArch;
  if (cross && !(platform === 'darwin' && hostPlatform === 'darwin')) {
    throw new Error(`Cross-building ${platform}-${arch} on ${hostPlatform}-${hostArch} is only supported between macOS architectures.`);
  }
  const started = Date.now();
  log(`target ${platform}-${arch} (${targetTriple(platform, arch)}), tensorflow ${options.withTensorflow ? 'on' : 'off'}, out ${outDir}`);

  fs.rmSync(outDir, { recursive: true, force: true });
  fs.mkdirSync(path.join(outDir, 'sites'), { recursive: true });
  const targetPython = await extractPython(platform, arch, cacheDir, outDir);
  // The interpreter that runs pip, compileall and the NLTK download: the target's own, or the
  // host's when building another architecture.
  let toolPython = targetPython;
  let wheelhouse;
  if (cross) {
    const toolDir = path.join(cacheDir, `tool-python-${hostPlatform}-${hostArch}`);
    fs.rmSync(toolDir, { recursive: true, force: true });
    toolPython = await extractPython(hostPlatform, hostArch, cacheDir, toolDir);
    wheelhouse = path.join(cacheDir, `wheelhouse-${platform}-${arch}`);
    fs.rmSync(wheelhouse, { recursive: true, force: true });
  }

  const besser = resolveSource('besser', options.besser, cacheDir);
  const backendReqs = path.join(besser.dir, 'besser', 'utilities', 'web_modeling_editor', 'backend', 'requirements.txt');
  const crossFor = cross
    ? {
        platforms: pipPlatforms(platform, arch),
        // Build every sdist (BESSER itself, pure-Python dependencies) into wheels natively first.
        prepare: (args) => {
          run(toolPython, ['-I', '-m', 'pip', 'wheel', '--disable-pip-version-check', ...pipCacheArgs(), '--wheel-dir', wheelhouse, ...args]);
          return wheelhouse;
        },
      }
    : undefined;
  // From the wheelhouse, the project is named by its package name instead of its checkout path.
  const besserByName = (args) => args.map((a) => (a === besser.dir ? 'besser' : a));
  const backendLock = lockFileFor('besser', besser.dir);
  requireLockForRelease('besser', backendLock, { release: options.release });
  // Resolve the agent and check its lock too before anything is installed (a release fails fast).
  const agent = options.withAgent ? resolveSource('agent', options.agent, cacheDir) : undefined;
  const agentLock = agent ? lockFileFor('agent', agent.dir, { withTensorflow: options.withTensorflow }) : null;
  if (agent) requireLockForRelease('agent', agentLock, { release: options.release, withTensorflow: options.withTensorflow });
  log(`installing BESSER from ${besser.label}${backendLock ? ` (hash-locked: ${LOCK_FILE})` : ' (no lock file: unhashed requirements)'}`);
  installSite(
    toolPython,
    path.join(outDir, 'sites', 'backend'),
    installSteps({ lock: backendLock, requirements: backendReqs, project: besser.dir }),
    crossFor,
    besserByName,
  );

  if (agent) {
    log(`installing the modeling agent from ${agent.label}${agentLock ? ` (hash-locked: ${path.basename(agentLock)})` : ' (no lock file: unhashed requirements)'}`);
    copyAgentTree(agent.dir, path.join(outDir, 'agent'));
    const reqs = path.join(cacheDir, `agent-requirements-${options.withTensorflow ? 'tf' : 'notf'}.txt`);
    fs.mkdirSync(cacheDir, { recursive: true });
    fs.writeFileSync(reqs, agentRequirements(fs.readFileSync(path.join(agent.dir, 'requirements.txt'), 'utf8'), options.withTensorflow));
    installSite(toolPython, path.join(outDir, 'sites', 'agent'), installSteps({ lock: agentLock, requirements: reqs }), crossFor, (a) => a);

    // BAF downloads these at every start when they are missing (offline: an error each time).
    const nltkDir = path.join(outDir, 'nltk_data');
    const env = { ...process.env, NLTK_ALLOW_PROXIED_URLOPEN: process.env.HTTPS_PROXY ? '1' : process.env.NLTK_ALLOW_PROXIED_URLOPEN };
    run(
      toolPython,
      ['-I', '-c', `import sys; sys.path.insert(0, sys.argv[1]); import nltk
for p in ("punkt", "punkt_tab"):
    assert nltk.download(p, download_dir=sys.argv[2], quiet=True), p`, path.join(outDir, 'sites', 'agent'), nltkDir],
      { env },
    );
    // Keep the extracted English models only (the agent's NLP language is English).
    const tokenizers = path.join(nltkDir, 'tokenizers');
    for (const name of fs.readdirSync(tokenizers)) {
      const full = path.join(tokenizers, name);
      if (name.endsWith('.zip')) fs.rmSync(full, { force: true });
    }
    for (const model of ['punkt', 'punkt_tab']) {
      const dir = path.join(tokenizers, model);
      for (const name of fs.readdirSync(dir)) {
        if (!/^(english|README|PY3)/i.test(name)) fs.rmSync(path.join(dir, name), { recursive: true, force: true });
      }
      const py3 = path.join(dir, 'PY3');
      if (fs.existsSync(py3)) {
        for (const name of fs.readdirSync(py3)) if (!/^(english|README)/i.test(name)) fs.rmSync(path.join(py3, name), { recursive: true, force: true });
      }
    }
  }

  const sizeBeforePrune = dirSize(outDir);
  const freed = prune(outDir, platform, options.keepPip);
  log(`pruned ${mb(freed)}`);

  const sizeBeforeCompile = dirSize(outDir);
  if (options.compile) {
    // Bytecode checked by hash, not mtime: the app's resources may be read-only (AppImage,
    // signed .app) and their mtimes change on install, so pycs written at runtime would not stick.
    const targets = [path.join(outDir, 'sites'), path.join(outDir, 'agent')].filter((p) => fs.existsSync(p));
    const stdlib = platform === 'win32' ? path.join(outDir, 'python', 'Lib') : path.join(outDir, 'python', 'lib');
    run(
      toolPython,
      ['-I', '-m', 'compileall', '-qq', '-j', '0', '--invalidation-mode', 'unchecked-hash',
        // Generator templates are data: a __pycache__ there would be copied into generated projects.
        '-x', '[\\\\/](templates?|tests?)[\\\\/]', ...targets, stdlib],
      { allowFailure: true },
    );
  }
  const sizeAfter = dirSize(outDir);

  const manifest = {
    schema: 1,
    platform,
    arch,
    python: { version: PYTHON_VERSION, release: PBS_RELEASE, triple: targetTriple(platform, arch) },
    layout: {
      python: pythonExecutable(platform),
      sites: { backend: 'sites/backend', agent: options.withAgent ? 'sites/agent' : null },
      agentDir: options.withAgent ? 'agent' : null,
      nltkData: options.withAgent ? 'nltk_data' : null,
    },
    release: options.release,
    besser: { source: besser.label, ref: besser.ref, commit: besser.commit, hashLocked: !!backendLock },
    agent: agent ? { source: agent.label, ref: agent.ref, commit: agent.commit, hashLocked: !!agentLock } : null,
    tensorflow: options.withAgent && options.withTensorflow,
    precompiled: options.compile,
    builtAt: new Date().toISOString(),
    sizes: {
      beforePrune: sizeBeforePrune,
      afterPrune: sizeBeforeCompile,
      total: sizeAfter,
      python: dirSize(path.join(outDir, 'python')),
      backend: dirSize(path.join(outDir, 'sites', 'backend')),
      agent: dirSize(path.join(outDir, 'sites', 'agent')) + dirSize(path.join(outDir, 'agent')),
    },
  };
  fs.writeFileSync(path.join(outDir, 'runtime.json'), `${JSON.stringify(manifest, null, 2)}\n`);

  log('sizes:');
  log(`  before pruning   ${mb(sizeBeforePrune)}`);
  log(`  after pruning    ${mb(sizeBeforeCompile)}`);
  log(`  with bytecode    ${mb(sizeAfter)}`);
  log(`  python/          ${mb(manifest.sizes.python)}`);
  log(`  backend          ${mb(manifest.sizes.backend)}`);
  log(`  agent            ${mb(manifest.sizes.agent)}`);
  for (const site of ['backend', 'agent']) {
    const top = largestEntries(path.join(outDir, 'sites', site), 8);
    if (top.length) log(`  largest in sites/${site}: ${top.map((e) => `${e.name} ${mb(e.bytes)}`).join(', ')}`);
  }
  log(`done in ${Math.round((Date.now() - started) / 1000)} s (${os.cpus().length} CPUs)`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main().catch((error) => {
    console.error(`[bundle-python] ${error instanceof Error ? error.message : String(error)}`);
    process.exit(1);
  });
}

/**
 * Finding a Python interpreter that has BESSER (and the backend's dependencies) installed.
 *
 * Order, first match wins:
 *   1. the `pythonPath` setting
 *   2. the `BESSER_PYTHON` environment variable
 *   3. `.venv` / `venv` inside the configured BESSER checkout
 *   4. `python3` / `python` on PATH (`python` / `py -3` / `python3` on Windows)
 *
 * Each candidate is verified by running a short script with it (`import besser`, then the
 * backend's own dependencies). The probe is injected so the order and the bookkeeping are
 * unit-testable without a Python on the machine.
 */
import path from 'node:path';

export type PythonSource = 'setting' | 'env' | 'checkout' | 'path';

export interface PythonCandidate {
  command: string;
  /** Arguments that must precede ours, e.g. `-3` for the Windows `py` launcher. */
  prefixArgs: string[];
  source: PythonSource;
}

export interface CandidateInput {
  settingPath?: string;
  envPath?: string;
  checkoutPath?: string;
  platform: NodeJS.Platform;
}

/** Backend modules besides `besser` the local backend cannot start without. */
export const REQUIRED_BACKEND_MODULES = ['fastapi', 'uvicorn'] as const;

/**
 * The script each candidate runs. Prints one JSON line; never raises, so a broken install is
 * reported as a reason instead of a traceback.
 */
export const PROBE_SCRIPT = [
  'import json, sys',
  'out = {"executable": sys.executable, "python": sys.version.split()[0]}',
  'try:',
  '    import besser',
  'except Exception as exc:',
  '    out.update(ok=False, reason="besser-missing", error=str(exc))',
  '    print(json.dumps(out)); sys.exit(0)',
  'try:',
  '    from importlib.metadata import version',
  '    out["version"] = version("besser")',
  'except Exception:',
  '    out["version"] = getattr(besser, "__version__", None)',
  'missing = []',
  `for name in (${REQUIRED_BACKEND_MODULES.map((m) => `"${m}"`).join(', ')}):`,
  '    try:',
  '        __import__(name)',
  '    except Exception:',
  '        missing.append(name)',
  'out.update(ok=not missing, missing=missing, reason="backend-deps-missing" if missing else None)',
  'print(json.dumps(out))',
].join('\n');

export interface ProbeResult {
  ok: boolean;
  /** Absolute path of the interpreter, as Python reports it. */
  executable?: string;
  version?: string | null;
  python?: string;
  reason?: 'besser-missing' | 'backend-deps-missing' | 'not-runnable' | 'bad-output' | null;
  missing?: string[];
  error?: string;
}

export type Probe = (candidate: PythonCandidate) => Promise<ProbeResult>;

export interface DiscoveryAttempt {
  candidate: PythonCandidate;
  result: ProbeResult;
}

export interface DiscoveryResult {
  found: { candidate: PythonCandidate; result: ProbeResult } | null;
  attempts: DiscoveryAttempt[];
}

const clean = (value: string | undefined): string => (value ?? '').trim();

/** Virtualenv interpreters inside a BESSER checkout, most conventional first. */
export function checkoutVenvPythons(checkoutPath: string, platform: NodeJS.Platform): string[] {
  const join = platform === 'win32' ? path.win32.join : path.posix.join;
  const venvs = ['.venv', 'venv'];
  return venvs.map((venv) =>
    platform === 'win32'
      ? join(checkoutPath, venv, 'Scripts', 'python.exe')
      : join(checkoutPath, venv, 'bin', 'python'),
  );
}

/** The candidates in discovery order, without duplicates. */
export function pythonCandidates(input: CandidateInput): PythonCandidate[] {
  const out: PythonCandidate[] = [];
  const seen = new Set<string>();
  const add = (command: string, source: PythonSource, prefixArgs: string[] = []) => {
    const key = [command, ...prefixArgs].join(' ');
    if (!command || seen.has(key)) return;
    seen.add(key);
    out.push({ command, prefixArgs, source });
  };

  add(clean(input.settingPath), 'setting');
  add(clean(input.envPath), 'env');
  const checkout = clean(input.checkoutPath);
  if (checkout) {
    for (const venvPython of checkoutVenvPythons(checkout, input.platform)) add(venvPython, 'checkout');
  }
  if (input.platform === 'win32') {
    add('python', 'path');
    add('py', 'path', ['-3']);
    add('python3', 'path');
  } else {
    add('python3', 'path');
    add('python', 'path');
  }
  return out;
}

/** Parse the probe script's output: the last line that is a JSON object. */
export function parseProbeOutput(stdout: string): ProbeResult {
  const lines = stdout
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .reverse();
  for (const line of lines) {
    if (!line.startsWith('{')) continue;
    try {
      const parsed = JSON.parse(line) as ProbeResult;
      if (typeof parsed.ok === 'boolean') return parsed;
    } catch {
      // keep looking
    }
  }
  return { ok: false, reason: 'bad-output', error: stdout.slice(0, 500) };
}

/** Try each candidate in order and stop at the first that passes. */
export async function discoverPython(candidates: PythonCandidate[], probe: Probe): Promise<DiscoveryResult> {
  const attempts: DiscoveryAttempt[] = [];
  for (const candidate of candidates) {
    let result: ProbeResult;
    try {
      result = await probe(candidate);
    } catch (error) {
      result = { ok: false, reason: 'not-runnable', error: error instanceof Error ? error.message : String(error) };
    }
    attempts.push({ candidate, result });
    if (result.ok) return { found: { candidate, result }, attempts };
  }
  return { found: null, attempts };
}

const describeCandidate = (candidate: PythonCandidate): string =>
  [candidate.command, ...candidate.prefixArgs].join(' ');

/** One sentence for the fallback banner and the logs. */
export function explainDiscoveryFailure(result: DiscoveryResult): string {
  const depsMissing = result.attempts.find((a) => a.result.reason === 'backend-deps-missing');
  if (depsMissing) {
    return (
      `BESSER is installed for ${describeCandidate(depsMissing.candidate)}, but the editor backend's ` +
      `dependencies are missing (${(depsMissing.result.missing ?? []).join(', ')}). ` +
      'Run: pip install -r besser/utilities/web_modeling_editor/backend/requirements.txt'
    );
  }
  const runnable = result.attempts.filter((a) => a.result.reason === 'besser-missing');
  if (runnable.length > 0) {
    return (
      `Python was found (${runnable.map((a) => describeCandidate(a.candidate)).join(', ')}) but BESSER is not installed in it. ` +
      'Install BESSER (pip install besser) or choose a Python or BESSER checkout in Settings.'
    );
  }
  return 'No Python interpreter was found. Install Python 3.11+ with BESSER, or choose one in Settings.';
}

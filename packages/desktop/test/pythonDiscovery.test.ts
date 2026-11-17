import { describe, expect, it } from 'vitest';

import {
  checkoutVenvPythons,
  discoverPython,
  explainDiscoveryFailure,
  parseProbeOutput,
  pythonCandidates,
  type ProbeResult,
  type PythonCandidate,
} from '../src/backend/pythonDiscovery';

describe('pythonCandidates', () => {
  it('orders setting, env, checkout venvs, then PATH (POSIX)', () => {
    const list = pythonCandidates({
      settingPath: '/opt/py/bin/python',
      envPath: '/env/python',
      checkoutPath: '/src/BESSER',
      platform: 'linux',
    });
    expect(list.map((c) => [c.source, c.command, ...c.prefixArgs].join(' '))).toEqual([
      'setting /opt/py/bin/python',
      'env /env/python',
      'checkout /src/BESSER/.venv/bin/python',
      'checkout /src/BESSER/venv/bin/python',
      'path python3',
      'path python',
    ]);
  });

  it('uses Scripts\\python.exe and the py launcher on Windows', () => {
    const list = pythonCandidates({ checkoutPath: 'C:\\src\\BESSER', platform: 'win32' });
    expect(list.map((c) => [c.command, ...c.prefixArgs].join(' '))).toEqual([
      'C:\\src\\BESSER\\.venv\\Scripts\\python.exe',
      'C:\\src\\BESSER\\venv\\Scripts\\python.exe',
      'python',
      'py -3',
      'python3',
    ]);
  });

  it('skips blanks and duplicates', () => {
    const list = pythonCandidates({ settingPath: '  ', envPath: 'python3', platform: 'darwin' });
    expect(list.map((c) => `${c.source}:${c.command}`)).toEqual(['env:python3', 'path:python']);
  });

  it('builds venv paths per platform', () => {
    expect(checkoutVenvPythons('/a', 'darwin')[0]).toBe('/a/.venv/bin/python');
  });
});

describe('parseProbeOutput', () => {
  it('reads the last JSON line, ignoring noise', () => {
    const out = 'some warning\n{"ok": true, "version": "8.10.1", "executable": "/x/python"}\n';
    expect(parseProbeOutput(out)).toMatchObject({ ok: true, version: '8.10.1', executable: '/x/python' });
  });

  it('reports unparseable output', () => {
    expect(parseProbeOutput('Traceback ...')).toMatchObject({ ok: false, reason: 'bad-output' });
  });
});

describe('discoverPython', () => {
  const candidates: PythonCandidate[] = [
    { command: 'a', prefixArgs: [], source: 'setting' },
    { command: 'b', prefixArgs: [], source: 'env' },
    { command: 'c', prefixArgs: [], source: 'path' },
  ];

  it('stops at the first candidate that passes', async () => {
    const seen: string[] = [];
    const results: Record<string, ProbeResult> = {
      a: { ok: false, reason: 'not-runnable' },
      b: { ok: true, version: '8.10.1' },
      c: { ok: true },
    };
    const found = await discoverPython(candidates, async (c) => {
      seen.push(c.command);
      return results[c.command];
    });
    expect(found.found?.candidate.command).toBe('b');
    expect(seen).toEqual(['a', 'b']);
  });

  it('turns probe exceptions into a not-runnable attempt', async () => {
    const result = await discoverPython(candidates.slice(0, 1), async () => {
      throw new Error('ENOENT');
    });
    expect(result.found).toBeNull();
    expect(result.attempts[0].result).toMatchObject({ ok: false, reason: 'not-runnable', error: 'ENOENT' });
  });
});

describe('explainDiscoveryFailure', () => {
  const c = (command: string): PythonCandidate => ({ command, prefixArgs: [], source: 'path' });

  it('prefers the missing backend dependencies explanation', () => {
    const text = explainDiscoveryFailure({
      found: null,
      attempts: [
        { candidate: c('python3'), result: { ok: false, reason: 'besser-missing' } },
        { candidate: c('/venv/python'), result: { ok: false, reason: 'backend-deps-missing', missing: ['fastapi'] } },
      ],
    });
    expect(text).toContain('/venv/python');
    expect(text).toContain('fastapi');
    expect(text).toContain('requirements.txt');
  });

  it('explains Python without BESSER', () => {
    const text = explainDiscoveryFailure({
      found: null,
      attempts: [{ candidate: c('python3'), result: { ok: false, reason: 'besser-missing' } }],
    });
    expect(text).toMatch(/python3.*BESSER is not installed/);
  });

  it('explains no Python at all', () => {
    expect(explainDiscoveryFailure({ found: null, attempts: [] })).toMatch(/No Python/);
  });
});

/**
 * Windows process-tree cleanup (review S2): python/besser_sidecar.py puts itself in a
 * kill-on-close Job object. Windows is not available here, so this checks the calls and the
 * structure against a fake kernel32 with a real Python; it was not run on Windows.
 */
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const PYTHON = ['python3', 'python'].find((cmd) => spawnSync(cmd, ['-c', 'import sys; assert sys.version_info >= (3, 9)']).status === 0);
const PYTHON_DIR = path.resolve(__dirname, '..', 'python');

const SCRIPT = `
import ctypes, json, sys
sys.path.insert(0, sys.argv[1])
import besser_sidecar as b

calls = []
def fn(name, result):
    def f(*args):
        calls.append([name] + [a if isinstance(a, (int, type(None))) else type(a).__name__ for a in args])
        return result(args) if callable(result) else result
    return f

class Kernel32:
    pass

def make(fail=None):
    k = Kernel32()
    k.CreateJobObjectW = fn("CreateJobObjectW", 0 if fail == "create" else 77)
    flags = {}
    def set_info(args):
        info = ctypes.cast(args[2], ctypes.POINTER(type(b._job_limit_structure()))).contents
        flags["limit"] = info.BasicLimitInformation.LimitFlags
        flags["size"] = args[3]
        return 0 if fail == "set" else 1
    k.SetInformationJobObject = fn("SetInformationJobObject", set_info)
    k.AssignProcessToJobObject = fn("AssignProcessToJobObject", 0 if fail == "assign" else 1)
    k.GetCurrentProcess = fn("GetCurrentProcess", -1)
    k.CloseHandle = fn("CloseHandle", 1)
    return k, flags

out = {}
k, flags = make()
out["ok"] = b.assign_kill_on_close_job(k)
out["calls"] = [c[0] for c in calls]
out["infoClass"] = [c for c in calls if c[0] == "SetInformationJobObject"][0][2]
out["flags"] = flags
out["kept"] = b._job_handle
for failure in ("create", "set", "assign"):
    calls.clear(); b._job_handle = None
    k, _ = make(failure)
    out[failure] = {"result": b.assign_kill_on_close_job(k), "closed": [c for c in calls if c[0] == "CloseHandle"]}
print(json.dumps(out))
`;

describe.skipIf(!PYTHON)('besser_sidecar.py: Windows kill-on-close job', () => {
  it('creates a job that kills its processes when the launcher’s handle closes, and joins it', () => {
    const run = spawnSync(PYTHON!, ['-I', '-c', SCRIPT, PYTHON_DIR], { encoding: 'utf8' });
    expect(run.stderr).toBe('');
    const out = JSON.parse(run.stdout);
    expect(out.ok).toBe(77);
    expect(out.calls).toEqual(['CreateJobObjectW', 'SetInformationJobObject', 'GetCurrentProcess', 'AssignProcessToJobObject']);
    expect(out.infoClass).toBe(9); // JobObjectExtendedLimitInformation
    expect(out.flags.limit).toBe(0x2000); // JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE, nothing else
    // sizeof(JOBOBJECT_EXTENDED_LIMIT_INFORMATION): 144 on 64-bit Windows, 112 on 32-bit.
    expect(out.flags.size).toBe(process.arch === 'ia32' ? 112 : 144);
    expect(out.kept).toBe(77);
  });

  it('gives up cleanly (closing the job) when Windows refuses a step', () => {
    const out = JSON.parse(spawnSync(PYTHON!, ['-I', '-c', SCRIPT, PYTHON_DIR], { encoding: 'utf8' }).stdout);
    expect(out.create).toEqual({ result: null, closed: [] });
    expect(out.set.result).toBeNull();
    expect(out.set.closed).toEqual([['CloseHandle', 77]]);
    expect(out.assign.result).toBeNull();
    expect(out.assign.closed).toEqual([['CloseHandle', 77]]);
  });
});

describe('Windows tree kill command (main process)', () => {
  it('asks taskkill for the tree, forced only for SIGKILL', async () => {
    const { windowsTreeKill } = await import('../src/backend/processTree');
    expect(windowsTreeKill(1234, 'SIGTERM')).toEqual({ command: 'taskkill', args: ['/pid', '1234', '/T'] });
    expect(windowsTreeKill(1234, 'SIGKILL')).toEqual({ command: 'taskkill', args: ['/pid', '1234', '/T', '/F'] });
  });
});

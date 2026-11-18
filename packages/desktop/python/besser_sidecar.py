"""Launcher for the desktop app's Python sidecars (the BESSER backend and the modeling agent).

The Electron main process starts every sidecar through this file, with the bundled
interpreter or the user's own Python, in isolated mode (``python -I``), so neither the user's
``PYTHONPATH`` nor their user site-packages leak in:

    python -I besser_sidecar.py --site <dir> [--site <dir>] [--path <dir>]
                                [--lexical-ic-fallback] (--module <name> | --script <file>) -- <args>

It only uses the standard library, and it:

* adds each ``--site`` directory with ``site.addsitedir`` (so ``.pth`` files work) and each
  ``--path`` directory to ``sys.path``;
* exits when the app goes away. The app keeps this process's stdin open and never writes to
  it: end of file means the app died (even a SIGKILL closes the pipe). A second check polls the
  parent pid. On POSIX the sidecar leads its own process group, so the whole group is
  terminated (uvicorn, the Spec-Driven Agent's subprocesses, ...). Windows has no process
  groups: there the launcher puts itself in a Job object that kills every process in it when
  its last handle closes, i.e. when this launcher exits for any reason (a normal quit, the
  app's taskkill, or the app dying), so no grandchild outlives it;
* for the agent, reads the LLM key the app passes in ``BESSER_DESKTOP_LLM_KEY`` and
  ``BESSER_DESKTOP_LLM_PROVIDER``, removes them from the environment (child processes never
  see them), and hands the key to the agent: an OpenAI key becomes the agent's server key
  (``nlp.openai.api_key``, never written to config.yaml), any other provider becomes the
  default bring-your-own-key of every request that does not bring its own;
* with ``--lexical-ic-fallback``, when Keras/TensorFlow is not installed, replaces BAF's
  TensorFlow intent classifier with ``besser_lexical_ic`` (see that module).
"""

from __future__ import annotations

import argparse
import os
import runpy
import signal
import site
import sys
import threading
import time

PARENT_POLL_SECONDS = 1.0
GRACE_SECONDS = 3.0


# --- Windows: a kill-on-close Job object ---------------------------------------------------

JOB_OBJECT_EXTENDED_LIMIT_INFORMATION_CLASS = 9  # JobObjectExtendedLimitInformation
JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE = 0x00002000

_job_handle = None  # kept for the life of the process: closing it is what kills the tree


def _job_limit_structure():
    """JOBOBJECT_EXTENDED_LIMIT_INFORMATION with only KILL_ON_JOB_CLOSE set (ctypes, no wintypes)."""
    import ctypes

    class IoCounters(ctypes.Structure):
        _fields_ = [(name, ctypes.c_uint64) for name in (
            "ReadOperationCount", "WriteOperationCount", "OtherOperationCount",
            "ReadTransferCount", "WriteTransferCount", "OtherTransferCount")]

    class BasicLimit(ctypes.Structure):
        _fields_ = [
            ("PerProcessUserTimeLimit", ctypes.c_int64),
            ("PerJobUserTimeLimit", ctypes.c_int64),
            ("LimitFlags", ctypes.c_uint32),
            ("MinimumWorkingSetSize", ctypes.c_size_t),
            ("MaximumWorkingSetSize", ctypes.c_size_t),
            ("ActiveProcessLimit", ctypes.c_uint32),
            ("Affinity", ctypes.c_size_t),
            ("PriorityClass", ctypes.c_uint32),
            ("SchedulingClass", ctypes.c_uint32),
        ]

    class ExtendedLimit(ctypes.Structure):
        _fields_ = [
            ("BasicLimitInformation", BasicLimit),
            ("IoInfo", IoCounters),
            ("ProcessMemoryLimit", ctypes.c_size_t),
            ("JobMemoryLimit", ctypes.c_size_t),
            ("PeakProcessMemoryUsed", ctypes.c_size_t),
            ("PeakJobMemoryUsed", ctypes.c_size_t),
        ]

    info = ExtendedLimit()
    info.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE
    return info


def assign_kill_on_close_job(kernel32=None):
    """Put this process (and so every process it starts) in a Job object that is killed when
    its last handle closes. Windows only; returns the job handle, or None when it could not be
    set up (an old Windows that forbids nested jobs, or a job that forbids it): then the
    launcher still exits with the app, as before, but grandchildren may survive it."""
    global _job_handle
    import ctypes

    if kernel32 is None:
        kernel32 = ctypes.WinDLL("kernel32", use_last_error=True)  # type: ignore[attr-defined]
    kernel32.CreateJobObjectW.restype = ctypes.c_void_p
    kernel32.CreateJobObjectW.argtypes = [ctypes.c_void_p, ctypes.c_wchar_p]
    kernel32.SetInformationJobObject.argtypes = [ctypes.c_void_p, ctypes.c_int, ctypes.c_void_p, ctypes.c_uint32]
    kernel32.AssignProcessToJobObject.argtypes = [ctypes.c_void_p, ctypes.c_void_p]
    kernel32.GetCurrentProcess.restype = ctypes.c_void_p

    job = kernel32.CreateJobObjectW(None, None)
    if not job:
        return None
    info = _job_limit_structure()
    if not kernel32.SetInformationJobObject(
        job, JOB_OBJECT_EXTENDED_LIMIT_INFORMATION_CLASS, ctypes.byref(info), ctypes.sizeof(info)
    ):
        kernel32.CloseHandle(job)
        return None
    if not kernel32.AssignProcessToJobObject(job, kernel32.GetCurrentProcess()):
        kernel32.CloseHandle(job)
        return None
    _job_handle = job
    return job


def _terminate_group(code: int = 0) -> None:
    """Stop this process and, on POSIX, the process group it leads.

    SIGTERM first, to the whole group (ourselves included: Python's default handler exits,
    uvicorn's shuts down gracefully), then SIGKILL whatever is left after a grace period.
    """
    if os.name == "posix":
        try:
            if os.getpgid(0) == os.getpid():
                os.killpg(os.getpid(), signal.SIGTERM)
                time.sleep(GRACE_SECONDS)
                os.killpg(os.getpid(), signal.SIGKILL)
        except OSError:
            pass
    os._exit(code)


def _app_gone(reason: str) -> None:
    # Our stdout/stderr lead to the dead app: a write can fail (EPIPE). Never let the
    # notice stop the exit.
    try:
        os.write(2, f"[besser-sidecar] the desktop app is gone ({reason}); exiting\n".encode())
    except OSError:
        pass
    _terminate_group(0)


def _watch_stdin() -> None:
    try:
        while os.read(0, 4096):
            pass
    except OSError:
        pass
    _app_gone("stdin closed")


def _watch_parent(parent_pid: int) -> None:
    while True:
        time.sleep(PARENT_POLL_SECONDS)
        if os.getppid() != parent_pid:
            _app_gone("parent changed")


def start_watchdogs() -> None:
    """Exit with the app: stdin EOF, plus a parent-pid check on POSIX."""
    threading.Thread(target=_watch_stdin, name="besser-sidecar-stdin", daemon=True).start()
    if os.name == "posix":
        threading.Thread(
            target=_watch_parent, args=(os.getppid(),), name="besser-sidecar-parent", daemon=True
        ).start()


def take_llm_key(environ=os.environ) -> tuple[str, str]:
    """Pop the desktop's LLM key and provider from the environment."""
    key = (environ.pop("BESSER_DESKTOP_LLM_KEY", "") or "").strip()
    provider = (environ.pop("BESSER_DESKTOP_LLM_PROVIDER", "") or "").strip().lower()
    return provider, key


class _AfterImport:
    """A meta-path finder that runs ``callback(module)`` once ``name`` has been imported.

    The agent must import ``baf.core.agent`` itself (its BAF patch refuses to install
    otherwise), so the launcher hooks the import instead of importing the module early.
    """

    def __init__(self, name: str, callback) -> None:
        self.name = name
        self.callback = callback

    def find_spec(self, fullname, path=None, target=None):
        if fullname != self.name:
            return None
        import importlib.util

        sys.meta_path.remove(self)
        spec = importlib.util.find_spec(fullname)
        if spec is None or spec.loader is None:
            return spec
        exec_module = spec.loader.exec_module
        callback = self.callback

        def exec_and_patch(module):
            exec_module(module)
            callback(module)

        spec.loader.exec_module = exec_and_patch
        return spec


def after_import(name: str, callback) -> None:
    sys.meta_path.insert(0, _AfterImport(name, callback))


def install_agent_key(provider: str, key: str) -> None:
    """Hand the desktop's key to the modeling agent without writing it anywhere."""
    if not key:
        return
    if provider in ("", "openai"):

        def patch_agent(module) -> None:
            from baf import nlp

            original = module.Agent.load_properties

            def load_properties(self, path):
                result = original(self, path)
                self.set_property(nlp.OPENAI_API_KEY, key)
                return result

            module.Agent.load_properties = load_properties

        after_import("baf.core.agent", patch_agent)
        return

    # Another provider: the default bring-your-own-key of requests that carry none.
    def patch_byok(byok) -> None:
        original_set_current = byok.set_current

        def set_current(req_provider=None, api_key=None, model=None, base_url=None):
            if not (api_key or "").strip():
                return original_set_current(provider, key, model, None)
            return original_set_current(req_provider, api_key, model, base_url)

        byok.set_current = set_current

    after_import("llm.byok", patch_byok)


def install_lexical_ic_fallback() -> bool:
    """Use the lexical intent classifier when Keras is not installed. True when installed."""
    import importlib.util

    if importlib.util.find_spec("keras") is not None:
        return False
    name = "baf.nlp.intent_classifier.simple_intent_classifier_tensorflow"

    def register(_nlp_engine) -> None:
        # BAF imports the TensorFlow classifier lazily, when the agent starts; by then the
        # package is loaded and the stand-in can import it.
        import types

        import besser_lexical_ic

        module = types.ModuleType(name)
        module.SimpleIntentClassifierTF = besser_lexical_ic.LexicalIntentClassifier
        sys.modules[name] = module

    after_import("baf.nlp.nlp_engine", register)
    sys.stderr.write(
        "[besser-sidecar] TensorFlow is not bundled: BAF's local intent classifier is the lexical one\n"
    )
    return True


def parse_args(argv: list[str]) -> tuple[argparse.Namespace, list[str]]:
    rest: list[str] = []
    if "--" in argv:
        index = argv.index("--")
        argv, rest = argv[:index], argv[index + 1 :]
    parser = argparse.ArgumentParser(prog="besser_sidecar")
    parser.add_argument("--site", action="append", default=[])
    parser.add_argument("--path", action="append", default=[])
    parser.add_argument("--lexical-ic-fallback", action="store_true")
    parser.add_argument("--agent-key", action="store_true", help="hand the desktop LLM key to the agent")
    parser.add_argument("--no-watchdog", action="store_true")
    target = parser.add_mutually_exclusive_group(required=True)
    target.add_argument("--module")
    target.add_argument("--script")
    return parser.parse_args(argv), rest


def main(argv: list[str] | None = None) -> None:
    args, rest = parse_args(sys.argv[1:] if argv is None else argv)
    if os.name == "nt":
        try:
            if assign_kill_on_close_job() is None:
                sys.stderr.write("[besser-sidecar] no kill-on-close job: child processes may outlive the app\n")
        except Exception as exc:  # never keep the sidecar from starting
            sys.stderr.write(f"[besser-sidecar] no kill-on-close job ({exc})\n")
    if not args.no_watchdog:
        start_watchdogs()
    # This file's directory (besser_lexical_ic), then the site and source directories.
    sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
    for directory in args.site:
        site.addsitedir(directory)
    for directory in reversed(args.path):
        sys.path.insert(1, directory)

    provider, key = take_llm_key()
    if args.lexical_ic_fallback:
        install_lexical_ic_fallback()
    if args.agent_key:
        install_agent_key(provider, key)

    if args.module:
        sys.argv = [args.module, *rest]
        runpy.run_module(args.module, run_name="__main__", alter_sys=True)
    else:
        script = os.path.abspath(args.script)
        sys.argv = [script, *rest]
        runpy.run_path(script, run_name="__main__")


if __name__ == "__main__":
    main()

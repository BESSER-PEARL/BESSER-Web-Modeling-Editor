# BESSER desktop app (`@besser/desktop`)

An Electron shell around the BESSER Web Modeling Editor. It serves the production webapp
build from disk and runs the BESSER FastAPI backend **and** the modeling agent (the
assistant's WebSocket service) as local sidecar processes, from a Python runtime bundled
with the app: install the app, and everything runs locally with nothing else installed. A
user's own Python with BESSER and the hosted services (`https://editor.besser-pearl.org`)
remain as fallbacks.

```
┌──────────────────────────── Electron main process (dist-electron/main.cjs) ────────────────────────────┐
│ single-instance lock · app menu · settings.json · secrets.json (safeStorage) · logs/{main,backend,agent}│
│                                                                                                         │
│  SidecarManager (src/backend/)            resources/runtime/  (scripts/bundle-python.mjs)               │
│   ├─ Sidecar "backend" ──spawn──▶ python -I besser_sidecar.py --site sites/backend                      │
│   │                                  --module besser…backend.cli --host 127.0.0.1 --port A   GET /health │
│   └─ Sidecar "agent"   ──spawn──▶ python -I besser_sidecar.py --site sites/agent --path agent/src       │
│                                      --script agent/modeling_agent.py   (config.yaml: 127.0.0.1:B)       │
│      each: free port → readiness poll → restart w/ backoff → stop tree (agent first)                     │
│      stdin pipe = parent-death signal: the launcher exits (and kills its process group) on EOF          │
│                                                                                                         │
│  app:// protocol ── app://besser/… → dist-webapp/ (SPA fallback, CSP)   app://desktop/… → static/        │
│  CORS bridge (webRequest), hosted services only · electron-updater (GitHub releases, packaged only)      │
└───────────────┬──────────────────────────────────────────────────────────────────────┬──────────────────┘
                │ IPC (sender-origin checked)                                           │
   ┌────────────▼───────────── editor window (sandbox, contextIsolation) ─┐   ┌────────▼────────────┐
   │ preload → window.besserDesktop.runtime { backendUrl: http://127.0.0.1:A/besser_api,             │
   │   agentWsUrl: ws://127.0.0.1:B, activeAgent, assistantNotice }        │   │ Settings / About /   │
   │ webapp: constant.ts reads it; useDesktopBridge shows the notices      │   │ splash (pagesPreload)│
   └───────────────────────────────────────────────────────────────────────┘   └─────────────────────┘
```

`src/main.ts` is the lifecycle (single instance, start, the editor window, backend restarts, quit)
and owns the app's state; its seams live in `src/app/`: `ipcHandlers.ts` (every IPC handler and its
sender check), `projectFileController.ts` (open/save/reveal, the open queue, "save before
quitting?"), `menuController.ts` (the menu and the update dialog), `pageWindows.ts` (Settings,
About) and `requestLog.ts`. The pure, unit-tested logic sits in the other folders.

## Commands

Run from the repository root.

```bash
npm install                     # also downloads the Electron binary (see "Proxies" below)
npm run dev:desktop             # webapp Vite dev server on :8080 + Electron pointed at it
npm run build:desktop           # webapp in desktop mode → packages/desktop/dist-webapp, then main/preloads
npm run dist:desktop            # build:desktop + installers for the current OS into packages/desktop/release/

npm run lint --workspace=@besser/desktop
npm run typecheck --workspace=@besser/desktop
npm test --workspace=@besser/desktop          # Vitest: pure logic, sidecars with fake processes, the launcher with python3
npm start --workspace=@besser/desktop         # build main/preloads and launch against dist-webapp/
```

The webapp production build needs more than Node's default heap on small machines:
`NODE_OPTIONS=--max-old-space-size=6144 npm run build:desktop`.

Per platform, `npm run dist:desktop` produces:

| OS      | Output (in `release/`)                                           | Notes                                             |
| ------- | ---------------------------------------------------------------- | ------------------------------------------------- |
| macOS   | `BESSER-<v>-mac-arm64.dmg`, `…-x64.dmg` (+ zips for updates)     | build on a Mac; unsigned unless `CSC_LINK` is set (an arm64 zip can be built on Linux: _Building the macOS app on Linux_) |
| Windows | `BESSER-<v>-win-x64.exe` (NSIS, per-user, choosable directory)   | build on Windows (or Linux with Wine)             |
| Linux   | `BESSER-<v>-linux-x86_64.AppImage`, `BESSER-<v>-linux-amd64.deb` |                                                   |

`npx electron-builder --config electron-builder.yml --dir` (from `packages/desktop`) builds an
unpacked app quickly for testing.

## The bundled Python runtime

`npm run bundle:python --workspace=@besser/desktop` (= `node scripts/bundle-python.mjs`) builds
`build/python/<platform>-<arch>/`, which electron-builder ships as `resources/runtime/` (and
`python/*.py`, the sidecar launcher, as `resources/sidecar/`). Run it before `dist:desktop`;
without it the app still builds and uses the user's Python or the hosted backend.

```bash
# from packages/desktop; default sources (development): the integration branches of both repositories
# (BESSER development, modeling-agent develop), which carry the React Flow line since 9.0.0
BESSER_SRC=/path/to/BESSER AGENT_SRC=/path/to/modeling-agent node scripts/bundle-python.mjs
BESSER_REF=<branch|tag|sha> AGENT_REF=<branch|tag|sha> node scripts/bundle-python.mjs
node scripts/bundle-python.mjs --arch x64               # on an arm64 Mac: cross-installs x64 wheels
node scripts/bundle-python.mjs --target-platform darwin-arm64   # on Linux: the Apple Silicon runtime
```

A **release** bundle (`--release`, or `BUNDLE_RELEASE=1`; the release workflow always passes it)
has no default source: both the BESSER and the modeling-agent source must be full commit SHAs,
given together as `BESSER_REF` + `AGENT_REF`, or else read from the reviewed pin file
`runtime-sources.json` (which pins nothing until a maintainer sets both commits in a pull
request). Local checkouts are refused. `--check-sources` prints the sources a run would use, or
fails, without downloading anything. Every source, development or release, must be of the React
Flow line: the script stops when BESSER has no `docs/source/migrations/uml-v4-shape.md` (its v4
diagram contract) or the agent has no `src/protocol/v4_to_v3.py` (its v4 boundary), as
BESSER v8.9.4 and modeling-agent v8.1.5 do not. `runtime.json` records the commit of each.

**Hash-locked dependencies.** When a source has `requirements-desktop.lock` at its root (a
`uv pip compile --universal --generate-hashes` lock its repository keeps current), its dependencies are
installed from it with `pip install --require-hashes --no-deps`: every file pip downloads must
match a hash in the lock. BESSER itself is then installed from the pinned checkout with
`--no-deps` (the agent is not pip-installed; its tree is copied). A release refuses to start
installing when a bundled source has no lock (both sources are checked before pip runs). A
development build without a lock falls back to the repository's own `requirements.txt` and says
so in its log. A cross build (macOS x64 on arm64, or macOS on Linux: _Building the macOS app on
Linux_ below) takes the locked step binary-only from PyPI, except the reviewed pure-Python sdists
in `PURE_PYTHON_SDISTS`. `runtime.json` records `hashLocked` per source.

| Path             | What                                                                                                                                                           |
| ---------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `python/`        | CPython 3.11.14 (python-build-standalone 20251014) from python-build-standalone (`install_only_stripped`, SHA-256 pinned per target, cached in `build/cache/`) |
| `sites/backend/` | `pip install --target`: BESSER + its `requirements-desktop.lock` (hash-checked; else `backend/requirements.txt`)                                              |
| `sites/agent/`   | `pip install --target`: the agent's `requirements-desktop.lock` (hash-checked; else `requirements.txt`, an older agent's TensorFlow extra dropped)               |
| `agent/`         | the agent's source tree: `modeling_agent.py`, `src/`, `patches/`, `uml_specs/`, `requirements.txt`                                                             |
| `nltk_data/`     | the English `punkt`/`punkt_tab` tokenizers BAF would otherwise download at every start                                                                         |
| `runtime.json`   | python version, sources/refs and commits, `hashLocked` per source, sizes, and the layout the app reads                                                         |

The backend and the agent have separate site directories because their pins conflict (BAF pins
`websockets==11.0.3`, the backend needs `>=15`); one interpreter runs both. The script prunes
headers, static libraries, Tk/IDLE, the stdlib test suite, pip, `__pycache__`, test suites,
C sources and console scripts (`.dist-info` metadata stays: BAF's patch check and many packages
read it), then precompiles everything with `--invalidation-mode unchecked-hash`: the app's
resources may be read-only (AppImage, signed `.app`) and their mtimes change on install, so
bytecode must not depend on them. Generator templates are not compiled (a `__pycache__` there
would be copied into generated projects).

Sizes on Linux x64 (measured 2026-12-08; BESSER `work` `682abf4f` (9.0.0, React Flow released)
and modeling-agent `agent-cli-providers` `b300fac` (protocol 2.5), both hash-locked; sizes in MiB
as the script prints them):

| Runtime on disk                                         | gzip of it (≈ installer share) | Agent cold start                                    |
| ------------------------------------------------------- | ------------------------------ | --------------------------------------------------- |
| 946 MiB (python 75 MiB, backend 214 MiB, agent 656 MiB) | 296 MiB                        | ~3 s (both sidecars ready 2.8–3.3 s after launch)   |

The Linux AppImage with the default runtime is 435 MiB (455,646,281 bytes). The 2026-12-08 update (9.0.0)
added 0.6 MiB (BESSER's app host client, Spec-Driven resume/finish and checklist modules, OCL
invariants in the generated backend); the agent none (its lock is unchanged). The 2026-12-02 update
added 0.5 MiB (BESSER's GUI read-aloud and TTS providers, the Component legacy reader). BESSER 8.11.0 added 2 MiB before that (the
traceability metamodel and the Spec-Driven Agent's new modules); agent 8.2.0 none. The
agent's lock leaves out `pyarrow`, `onnxruntime` and `kubernetes` (required by streamlit and
chromadb, never imported by the agent), which took the runtime down from 1.25 GB / 379 MB
compressed before. Pruning saves ~86 MiB; bytecode adds ~213 MiB on disk and saves ~0.5 s
(backend) to ~2.5 s (agent) per start, since read-only app files cannot cache it. The biggest
remaining agent dependencies: chromadb's Rust bindings 56 MiB, pandas 38 MiB, numpy 60 MiB,
streamlit 26 MiB.

**No TensorFlow.** From 8.2.0 the agent gives no state an intent: every message, typed or spoken,
is routed by its own LLM classifier, so BAF builds and trains no intent classifier and nothing
imports TensorFlow (its log says "training started" and "training finished" in the same
millisecond). Since the 2026-12-02 update the agent no longer asks for BAF's `[tensorflow]` extra
at all (its `requirements-desktop-tensorflow.lock` holds the same pins as the default lock), so the
bundle script's `--with-tensorflow` / `BUNDLE_WITH_TF=1`, the release workflow's `with_tensorflow`
input, the `tensorflow` field of `runtime.json` and the app's 600 s agent start limit for it were
removed. An old flag is refused with an explanation instead of being ignored. An agent older than
8.2.0 trained a Keras network per state at every start and is not a supported source any more.

**What the bundled runtime does not ship** (the Spec-Driven Agent's build and check tools). The
runtime holds Python and the two services, nothing else. The Spec-Driven Agent runs the user's own
tools for the apps it builds, found on the `PATH` the app inherited:

- **Node.js and npm** to install and build a generated web frontend (as before).
- **The screen check** (new in BESSER 8.11.0, `besser/spec_driven_agent/validation/ui_probe.py` and
  its `ui_probe_driver.mjs`, which the runtime does ship): after a frontend build passes, it opens
  every screen in a headless browser. It needs **Node.js 22 or later** (the driver uses Node's global
  `WebSocket` for the DevTools protocol) and a **Chromium-family browser** on `PATH`
  (`chromium`, `chromium-browser`, `google-chrome`, `microsoft-edge`, …; on Windows also the usual
  Chrome/Edge install folders). It never downloads a browser. On Linux it also needs the run sandbox
  (bubblewrap), like the agent's other checks.
- Without them the check does not run and says so, in the run's verification report, as one
  warning: `screens: not run (no browser available)`, `screens: not run (Node.js is not available)`,
  or, with an older Node, `this Node.js has no WebSocket client (Node 22 or later is needed)`.
  Nothing fails; the run is simply not screen-checked. Verified with the bundled runtime and an
  empty `PATH`. The server setting `BESSER_LLM_SCREEN_CHECK=0` turns it off.
- An app opened from the Finder, the Start menu or a desktop launcher gets the session's default
  `PATH`, not the shell profile's (nvm, Homebrew on macOS): `node`, `npm` and a browser installed
  there are not found, and Chrome in `/Applications` never is on macOS. Not fixed here (see
  Follow-ups).

## Building the macOS app on Linux

**Never launched.** The Apple Silicon build below was made on Linux x64 (2026-12-08) and checked
only statically: no Mac has started it, so whether the sidecars and the editor come up on macOS is
unknown. It is ad-hoc signed, not with a Developer ID, and not notarized.

1. **Runtime**: `node scripts/bundle-python.mjs --target-platform darwin-arm64` (same sources and
   locks as a native build). `bundle-python.mjs` runs pip with the host's python-build-standalone
   interpreter and `--platform macosx_13_0_arm64 --python-version 3.11.14 --only-binary=:all:`
   (13 is Electron 45's `LSMinimumSystemVersion`; the full Python version matters because pip
   checks `Requires-Python` against it, and the lock pins soupsieve 4.1.1, which needs 3.11.5).
   pip would evaluate the lock's environment markers for the host, so the script evaluates them
   for the target first (pip's own `packaging`) and installs a copy of the lock without the false
   entries, every hash kept. For darwin-arm64 that drops colorama, django 6.1.3, httpx2-jsfetch,
   pywin32, soupsieve 2.10, tzdata (backend) and colorama, **greenlet** (not on arm64),
   httpx2-jsfetch, networkx 3.7, numpy 2.5.5, soupsieve 2.10, sqlalchemy 2.0.58, **watchdog** (not on
   macOS) (agent): the macOS runtime has 73 backend and 167 agent distributions, the Linux one 73
   and 169, at the same versions. Two locked packages publish no wheel any target can use,
   `langdetect` 1.0.9 (an sdist and a `py2` wheel) and `text2num` 2.5.0 (an sdist): both are pure
   Python, so pip builds them on the host from their hash-checked sdist (`--no-binary`), and the
   script refuses the runtime unless each installed as a `py3-none-any` wheel with no native file.
   NLTK's tokenizers are fetched with a host copy of NLTK and its dependencies from the agent's lock
   (the target's `regex` cannot load on Linux). The script fails if any ELF file is left. Checked on
   the 2026-12-08 build: 181 Mach-O files, each with an arm64 slice (some universal2), none needs
   more than macOS 13 (only pypdfium2's `libpdfium.dylib` needs 13; the rest 11 or 12), every
   `@rpath`/`@loader_path` dependency resolves inside the runtime, and the extension modules match
   the Linux runtime's one for one except the platform ones (psutil `_psutil_osx`, pypdfium2's dylib,
   numpy's OpenBLAS in `.dylibs`).
2. **App**: `CSC_IDENTITY_AUTO_DISCOVERY=false npx electron-builder --config electron-builder.yml
   --mac dir --arm64 --publish never` gives `release/mac-arm64/besser.app` (named after
   `executableName`; the menu and Dock say BESSER). The runtime is taken from
   `build/python/darwin-${arch}` (`mac.extraResources`; electron-builder's `${platform}` is the build
   host's, so the shared list cannot name it). Fuses as on Linux (RunAsNode, NODE_OPTIONS and
   `--inspect` off), `Info.plist` 9.0.0, minimum macOS 13. electron-builder skips signing on
   Linux, and the dmg target needs a Mac.
3. **Signing**: Apple Silicon runs no unsigned arm64 code, and flipping the fuses breaks Electron's
   own signature. `rcodesign sign release/mac-arm64/besser.app` (apple-codesign 0.29.0, Linux
   build) signs ad hoc every nested bundle and Mach-O file, the runtime's included, then the app.
   `rcodesign verify` does not handle ad-hoc signatures (it reports a CMS error); instead each
   arm64 slice's page hashes and each bundle's `CodeResources` were checked against the files.
4. **Zip**: `zip -r -y` (keeps the framework and Python symlinks) of the signed app. On the Mac,
   unpack it with `ditto -x -k`, clear the quarantine (`xattr -cr`), re-sign ad hoc
   (`codesign --force --deep --sign -`) and open it. Auto-update does not apply to such a build (no
   `app-update.yml`, no Developer ID).

## Modes

Settings (File › Settings…, or ⌘, / Ctrl+,):

**Backend** — resolved by `src/backend/modes.ts`:

- **Automatic** (default): the bundled runtime when the app has one, else a Python with BESSER
  (discovery below), else the hosted backend, with the reason in a notice and in Settings.
- **Bundled**: only the bundled runtime (hosted with a warning if the build has none).
- **Your Python**: only discovery (hosted with a warning if it fails).
- **Hosted**: always `https://editor.besser-pearl.org/besser_api`.

**Modeling assistant**: _On this computer_ (default: the bundled agent whenever the runtime has
it) or _Hosted_. A custom agent URL (setting or `BESSER_DESKTOP_AGENT_WS_URL`) wins over both.
The user-Python backend mode has no agent of its own, so the assistant is hosted there unless a
custom URL is set.

Python discovery order for _Your Python_ (first one that passes wins), each verified by
running a probe script that imports `besser`, then `fastapi` and `uvicorn`:

1. the _Python interpreter_ setting
2. the `BESSER_PYTHON` environment variable
3. `.venv/` then `venv/` in the _BESSER checkout_ setting
4. `python3`, `python` on `PATH` (`python`, `py -3`, `python3` on Windows)

## Sidecars

`SidecarManager` runs up to two `Sidecar`s, all through the launcher
`python/besser_sidecar.py`:

|             | Backend                                                                                                                                                 | Agent                                                                                                                                                                                                                                                                  |
| ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Command     | `python -I -u -X utf8 -B besser_sidecar.py --secrets-on-stdin --site sites/backend --module besser.utilities.web_modeling_editor.backend.cli -- --host 127.0.0.1 --port A` | `… --site sites/agent --path agent/src --script agent/modeling_agent.py`                                                                                                                                                           |
| Port        | 19000–19002, else any free port                                                                                                                         | 19010–19012, else any free port                                                                                                                                                                                                                                        |
| Ready when  | `GET /health` answers `{"status":"ok"}` (90 s limit)                                                                                                    | `GET /health` on its port answers `200 {"status":"ok"}` with the local token (`src/backend/agentReadiness.ts`; an older agent without `/health` counts as ready once its WebSocket accepts a TCP connection; 180 s limit). The agent of 2026-12-08 answers `"protocolVersion": "2.5"`                                                                                  |
| Working dir | `<userData>/backend` (generated output)                                                                                                                 | `<userData>/agent`: `config.yaml` (written at each start: `127.0.0.1:B`, origins `app://besser` + the dev server, no key), the UML vector store, `cache/` (`XDG_CACHE_HOME`, `HF_HOME`, `TIKTOKEN_CACHE_DIR`)                                                          |
| Env         | `CORS_ORIGINS` = `app://besser` only (plus the Vite dev server's origin in an unpackaged dev run)             | `BESSER_BACKEND_URL` = the local backend, `NLTK_DATA`, `BESSER_AGENT_ALLOW_CUSTOM_BASE_URL=1` (the assistant's "local" provider can reach an OpenAI-compatible server on this machine), `BESSER_AGENT_CHAT_CAP_WINDOW_SECONDS=0` (the shared-key chat caps off: a Settings OpenAI key is the agent's server key but the user's own); shell `*_API_KEY` variables are removed |
| Log         | `logs/backend.log`                                                                                                                                      | `logs/agent.log`                                                                                                                                                                                                                                                       |

`-I` (isolated mode) keeps the user's `PYTHONPATH`, `PYTHONHOME` and user site-packages out;
`-B` writes no bytecode into the app. With the user's Python only `-u` is passed (their setup
may rely on `PYTHONPATH`).

The backend starts first, then the agent; both start without waiting for each other, and the
splash shows both. The editor loads once the backend is healthy (90 s at most) and the agent is
up (30 s at most: the assistant reconnects by itself). Measured cold start of the packaged AppImage (Linux, fresh profile): both sidecars ready ~3.7 s after launch, editor shown at ~4.1 s (2026-12-08).

A crash restarts that sidecar after 1 s, 2 s, 4 s, … (30 s cap); one crashing never touches the
other. After 5 crashes in a row the backend falls back to hosted (window reload), and the agent
turns into a notice offering the hosted assistant. On quit the agent then the backend get
SIGTERM on their process group, then SIGKILL after 4 s (`taskkill /T [/F]` on Windows).

**Secrets on stdin** (`src/backend/stdinSecrets.ts`, review finding S5): `BESSER_LOCAL_TOKEN`,
`BESSER_DESKTOP_LLM_KEY`/`_PROVIDER`, a shell key forwarded to an assistant-engine CLI
(`BESSER_CLI_ENV_*_API_KEY`) and `GITHUB_CLIENT_SECRET` are never in a sidecar's environment. The
app writes them as one JSON line on the launcher's stdin; `--secrets-on-stdin` reads that line
before anything else and sets them in `os.environ`, where the backend's and the agent's settings
read them. A process's *initial* environment (`/proc/<pid>/environ`, `ps e`) is readable by any
process of the same user for the life of the process, even after Python pops a variable; values
set later are not in it. The end-to-end run checks that the token is in no sidecar's
`/proc/<pid>/environ` or command line. (A process of the same user that attaches a debugger can
still read the memory; this closes the passive read only.)

**Orphans**: after that first line, the launcher holds a pipe on stdin that the app never writes
to again. When the app
dies, even by SIGKILL, the pipe closes; the launcher sees end-of-file, SIGTERMs its process
group (uvicorn, the Spec-Driven Agent's subprocesses…), then SIGKILLs it after 3 s. A second
thread polls the parent pid (POSIX). Windows has no process groups: the launcher exits, but
grandchildren used to outlive it. Now the launcher first puts itself in a **kill-on-close Job
object** (`JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE`, through `ctypes`): every process it starts joins
the job, and when the launcher exits for any reason (a normal quit, `taskkill`, the app dying and
closing its stdin) its job handle closes and Windows kills the whole tree. If Windows refuses the
job (an old Windows that forbids nested jobs), the launcher logs it and runs as before. The calls
and the structure are unit-tested against a fake `kernel32` (`test/windowsJob.test.ts`); **this
was not run on Windows**.

## The assistant's API key

A local agent cannot ship the hosted service's key, so the user brings one: Settings › Assistant
API key, for the providers the agent's BYOK supports (OpenAI, Anthropic, Mistral, Nebius).

- `src/settings/keyStore.ts` encrypts it with Electron `safeStorage` (Keychain, DPAPI,
  libsecret/KWallet) into `<userData>/secrets.json` (mode 0600, ciphertext + provider only).
  On Linux without a keyring safeStorage falls back to a fixed password (`basic_text`): the app
  treats that as no secure storage and keeps the key in memory for the session only, and
  Settings says so. A ciphertext that cannot be decrypted (profile copied to another machine)
  counts as no key.
- The Settings page sends the key to the main process and never gets it back; IPC returns
  `{configured, provider, storage}`. The key is never logged.
- The main process passes it to the agent as `BESSER_DESKTOP_LLM_KEY` /
  `BESSER_DESKTOP_LLM_PROVIDER` on the launcher's stdin (above, _Secrets on stdin_), never in the
  process environment. The agent reads both once at startup (modeling-agent `app/desktop_key.py`)
  and removes them from `os.environ` (its children never see them): an OpenAI key becomes
  the agent's server key (`nlp.openai.api_key`, set after `config.yaml` is loaded, never written
  to it); another provider becomes the default bring-your-own-key of every request that carries
  none (a key typed in the assistant's own dialog still wins). OpenAI covers every feature;
  voice input (Whisper) and the UML-specification RAG (OpenAI embeddings) need an OpenAI key.
- **An OpenAI key also goes to the local backend**, as its `OPENAI_API_KEY` (on its stdin as well,
  never in its environment). The backend's personalization features call OpenAI with the server's
  own key, which the editor never sends: agent personalization (`/transform-agent-model-json`
  rewrites the replies), GUI text rules (`/personalize-gui-page`) and GUI read-aloud audio
  (`/generate-gui-audio`, `BESSER_GUI_TTS_*` default to OpenAI). Without an OpenAI key in Settings a
  key exported in the shell the app inherited is used (moved to stdin too); without either, audio
  answers "OPENAI_API_KEY is required…" (shown under the Play button) and agent personalization
  fails with the backend's generic "Internal server error". Another provider's key never reaches
  the backend.
- Saving or removing the key restarts the services and reloads the editor.

Without a key the local agent still runs (a key entered in the assistant's own dialog works
with it), and the editor shows _"The assistant runs on this computer and needs an API key…"_
with **Add an API key in Settings** and **Use the hosted assistant** (sets the assistant to
hosted; the backend stays local). Settings shows the same notice. Without any key the agent
cannot do anything useful: every turn needs the LLM (it would answer with a generic starter
diagram), hence the notice.

## Assistant engine: the user's installed AI CLI

Besides the API key, the local assistant can run on an AI command-line tool the user installed
and signed in to themselves: Settings › Assistant engine offers
**API key**, **Claude Code (your installed CLI)** and **Codex (your installed CLI)**.

```
 Settings › Assistant engine ─▶ EngineDetector (src/engines/)
   find claude / codex: PATH, then ~/.local/bin, ~/.claude/local, npm/pnpm/bun/volta globals,
                        Homebrew, %APPDATA%\npm, WinGet links
   <cli> --version, then its own status command: `claude auth status` (JSON) / `codex login status`
   → ready │ needs sign-in (shows `claude auth login` / `codex login`) │ not installed
 SidecarManager ─▶ agent env: BESSER_LLM_PROVIDER=claude-code|codex, BESSER_ENABLE_*_PROVIDER=1,
                   BESSER_LLM_CLI_PATH=<found>, BESSER_LLM_MODEL=<user's model, optional>,
                   PATH=<cli dir>:…, BESSER_CLI_ENV_ANTHROPIC_API_KEY|OPENAI_API_KEY (user's shell key,
                   for the CLI only); HOME / CLAUDE_CONFIG_DIR / CODEX_HOME untouched
                └▶ backend env, Claude Code only: the same variables (code generation)
 agent (llm/cli_engine.py) ─▶ claude -p --input-format stream-json --output-format stream-json
                              --tools "" --strict-mcp-config --no-session-persistence …  (prompt on stdin)
                          └─▶ codex exec --json --ephemeral --sandbox read-only … -        (prompt on stdin)
```

- **The app never signs anyone in and never reads, copies or parses the CLIs' credentials.**
  It runs the CLI the user installed; the CLI authenticates however the user set it up (its own
  login, an API key, a cloud provider). Settings shows the command to run in a terminal; "Check
  again" re-runs only the version and status commands (no LLM call), and restarts the services
  when the engine in use became ready.
- The CLI keeps the user's own config: the agent's environment does not change `HOME` (changing
  it would hide the macOS Keychain login) and keeps `CLAUDE_CONFIG_DIR` / `CODEX_HOME` as the app
  inherited them. The bundled runtime stays isolated (`python -I`, its own sites and caches); only
  the CLI subprocess gets the user's `XDG_CACHE_HOME` back.
- **Configuration folder** (Settings › Assistant engine, per CLI): a `CLAUDE_CONFIG_DIR` or
  `CODEX_HOME` set only in a shell profile is invisible to an app opened from the Finder, the Start
  menu or a desktop launcher. The optional field sets it for the CLI only: the status command the
  app runs gets it, and the agent receives it as `BESSER_CLI_ENV_CLAUDE_CONFIG_DIR` /
  `BESSER_CLI_ENV_CODEX_HOME`, which it hands to the CLI subprocess under the real name; the
  agent's own environment is unchanged. Only absolute paths are kept.
- The BESSER assistant uses the CLI as its language model only: its own system prompt, no tools,
  no MCP servers, no saved session. It never presents itself as Claude Code or Codex; the editor
  footer says _"Runs on this computer using your Claude Code."_ (or Codex).
- A key typed in the assistant's own dialog still wins over the engine for that session.
- **Code generation runs on the engine too, Claude Code only.** With Claude Code chosen, the
  backend sidecar gets the same variables as the agent (`BESSER_ENABLE_CLAUDE_CODE_PROVIDER=1`,
  `BESSER_LLM_PROVIDER=claude-code`, `BESSER_LLM_CLI_PATH`, `BESSER_LLM_MODEL` when set, the CLI's
  folder first on `PATH`, the `BESSER_CLI_ENV_*` forwarding with keys on stdin), so BESSER's
  Spec-Driven Agent offers the CLI as its local engine (`local_engine` in
  `GET /spec-driven/config`). Without a key of their own, the editor then starts runs on it with
  no key (provider `claude-code`) and the assistant's confirmation says so; a key in the editor
  still wins, and the key dialog lists the engine so it can be picked over a key. BESSER has no
  Codex provider: with Codex the backend gets no engine variables and generation still needs a
  key. Same build flag and the same policy as the assistant; the engine is detected once per
  start, before the backend, and a change of engine restarts both sidecars.

### Feature flags (build time)

`scripts/features.mjs` decides, `scripts/build.mjs` bakes into the main process
(`src/shared/features.ts`):

| Flag                                 | `npm run dev:desktop` | Every other build (`build`, `build:all`, `start`, `dist`, `--release`, electron-builder, CI) |
| ------------------------------------ | --------------------- | -------------------------------------------------------------------------------------------- |
| `BESSER_ENABLE_CLAUDE_CODE_PROVIDER` | on (dev opt-in)       | **off**                                                                                      |
| `BESSER_ENABLE_CODEX_PROVIDER`       | on (dev opt-in)       | **off**                                                                                      |

Only an explicit `1` (or `true`/`on`/`yes`) in the variable turns an engine on; `dev:desktop`
(`scripts/dev.mjs`) sets both unless they are already set, so `0` still turns one off there. A
main process built without the flags (or the unit tests) has both off. Every build prints the
engines it bakes in, warns when a release build enables one, and the app logs them at startup
(`main.log`: "Assistant engines in this build: …"). `desktop-release.yml` sets both to `0`.

> **Enable `BESSER_ENABLE_CLAUDE_CODE_PROVIDER` in a public release only after Anthropic has
> approved this integration** (see the Agent SDK overview, authentication note: "Unless previously
> approved, Anthropic does not allow third party developers to offer claude.ai login or rate
> limits for their products, including agents built on the Claude Agent SDK. Use the API key
> authentication methods ... instead.").
>
> **Enable `BESSER_ENABLE_CODEX_PROVIDER` only once OpenAI's terms clearly allow** a third-party
> app to drive the user's Codex CLI on their ChatGPT sign-in. OpenAI's Codex authentication docs
> recommend API keys for programmatic Codex use, and offer third-party apps ChatGPT plan usage
> through their own "Sign in with ChatGPT" program instead.

With a flag off the engine is not offered in Settings, a saved choice falls back to the API key,
and the agent ignores `BESSER_LLM_PROVIDER` for it too.

Environment overrides, mostly for development. The three that replace what the app loads or
runs (`BESSER_DESKTOP_RUNTIME_DIR`, `BESSER_DESKTOP_DEV_SERVER_URL`, `BESSER_DESKTOP_WEBAPP_DIR`)
are ignored by a packaged app (`src/shared/devEnv.ts`; `main.log` says so when one is set):

| Variable                           | Effect                                                                    |
| ---------------------------------- | ------------------------------------------------------------------------- |
| `BESSER_DESKTOP_RUNTIME_DIR`       | use this bundled runtime directory                                        |
| `BESSER_PYTHON`                    | Python to try after the setting (_Your Python_)                           |
| `BESSER_DESKTOP_BACKEND_URL`       | use this already-running backend, e.g. `http://localhost:9000/besser_api` |
| `BESSER_DESKTOP_AGENT_WS_URL`      | modeling agent WebSocket (the setting wins)                               |
| `BESSER_DESKTOP_DEV_SERVER_URL`    | load the renderer from this Vite dev server (set by `dev:desktop`)        |
| `BESSER_DESKTOP_WEBAPP_DIR`        | serve the webapp from another build directory                             |
| `BESSER_DESKTOP_USER_DATA`         | use another profile directory (tests, screenshots)                        |
| `BESSER_DESKTOP_DISABLE_UPDATES=1` | never check for updates                                                   |
| `BESSER_DESKTOP_LOG_REQUESTS=1`    | log every network request's URL (no query) to `logs/requests.log`         |

### The hosted backend and the app origin

Only for the hosted services: the local sidecars accept `app://besser` themselves.
The hosted backend's CORS allow-list and the modeling agent's WebSocket only accept
`https://editor.besser-pearl.org`. For requests to that host only, the main process rewrites
the outgoing `Origin` from `app://besser` to the web editor's origin and the returned
`Access-Control-Allow-Origin` back to `app://besser` (`src/protocol/corsBridge.ts`). A cleaner
long-term fix is to add `app://besser` to the hosted services' allow-lists
(`CORS_ORIGINS` in BESSER's deployment, and the agent's origin check); the bridge can then go.

## Languages

The Settings, About and splash windows and the app's own dialogs (save before quit) are translated
into the webapp's six languages from `packages/i18n/<lang>/desktop.json` (English is the source and
the fallback; `npm run i18n:check` / `i18n:validate` cover the bundle). They follow the editor's
language: the webapp reports it (`setLanguage`), the app keeps it in `settings.json` and reloads an
open Settings/About window; before the editor has said anything, the system language is used. The
pages get their strings from the main process (`pageStrings`; their CSP allows no fetch) and
`static/i18n.js` fills `data-i18n`, `data-i18n-rich` (with `command` spans) and
`data-i18n-placeholder`.

Sentences the main process composes travel as keys (`DesktopText`: `{ key, vars }`, a var may be a
key itself, e.g. an engine's name) next to their English text, which the logs keep: the assistant
notice (`notices.*` in `backend/modes.ts`; `runtimeSync` and `getRuntimeInfo` translate it into the
app's current language, and the editor asks again after a language change), the CLI engines' names
and status lines (`engines.*`, `EngineStatus.text`, shown by Settings), and the splash's step lines
(the `settings.status.*` state texts). Not translated: the native menu bar and diagnostic details
(the fallback reason, a failed sidecar's error, which stay as the process reported them).

## Theme

The Settings, About and splash pages (`static/pages.css`) follow `prefers-color-scheme`, which the
main process drives with `nativeTheme.themeSource`. It is `system` (the OS's scheme) until the user
toggles the editor's theme: the editor then sends `setTheme('light' | 'dark')` (from its toggle,
and at start when a choice is stored), the app keeps it as `theme` in `settings.json` and applies it
before any window opens on the next start. The editor itself keys on its own `data-theme`, so the
OS scheme does not change it.

## Webapp integration

The webapp change is small and inert in a browser:

- `shared/constants/constant.ts`: `BACKEND_URL` and `UML_BOT_WS_URL` take
  `window.besserDesktop.runtime` first (read once at module load, which is why the app
  reloads the window when the backend changes).
- `shared/types/desktop.ts`: the slice of the preload API the webapp uses (keep it in sync
  with `src/shared/contract.ts`).
- `app/hooks/useDesktopBridge.tsx` (mounted in `application.tsx`): File menu commands (New →
  Project Hub, Save/Save As → `.besser` file via the JSON export envelope, Export → the Export
  dialog), project files opened from the OS (imported with `importProjectFromJson` and
  loaded), and the "Using the hosted BESSER backend" notice.
- `.env.desktop` and the `build:desktop` script (`vite build --mode desktop`).

## GitHub sign-in

The backend runs GitHub's OAuth web flow; in a browser its callback redirects to the web editor
with `#github_session=…`. In the app, *Sign in with GitHub* calls `window.besserDesktop.signInWithGitHub()`,
and the main process (`src/github/`) runs the same flow in a dedicated **auth window**: no preload,
sandboxed, its own session partition (`persist:besser-github-auth`, so GitHub's cookies never mix
with the editor's), `window.open` denied, only the backend's origin and https pages allowed. The
backend's last redirect, the one that carries `#github_session=<id>&username=<login>` or
`?error=<code>` (also GitHub's own `?error=access_denied` on the callback), is cancelled before it
loads and handed back to the editor, which stores the session exactly as the web callback does.
Closing the window cancels; it gives up after 10 minutes. No backend change is needed.

Which backend signs in is the one the window uses:

- **Hosted** (and a custom `BESSER_DESKTOP_BACKEND_URL`): works as is, with the hosted backend's
  OAuth App and callback. Later GitHub calls go to the same backend through the CORS bridge.
- **Local** (bundled runtime or your Python): the local backend has no OAuth App of its own. A
  build can give it one; otherwise the editor says sign-in needs *Settings › Backend › Hosted*.

**What a maintainer registers for local sign-in** (optional):
1. A *separate* GitHub OAuth App (Settings › Developer settings › OAuth Apps), e.g. "BESSER
   Desktop", with **Authorization callback URL `http://127.0.0.1/besser_api/github/auth/callback`**.
   GitHub accepts any port on a loopback callback, so the local backend's per-launch port works.
2. Its client id and secret as repository secrets `DESKTOP_GITHUB_CLIENT_ID` and
   `DESKTOP_GITHUB_CLIENT_SECRET`; `desktop-release.yml` passes them to `build:desktop`, which bakes
   them into the main process (`__BESSER_GITHUB_OAUTH__`). In an unpackaged run the environment
   variables `BESSER_DESKTOP_GITHUB_CLIENT_ID` / `_SECRET` work too.
3. Accept that a secret shipped in an installer is not confidential (true of every desktop OAuth
   client): never reuse the hosted app's credentials, and scope the app to this purpose.

With an app configured, the local backend is started with `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET`,
`GITHUB_REDIRECT_URI=http://127.0.0.1:<port>/besser_api/github/auth/callback` and
`DEPLOYMENT_URL=app://besser/github-signed-in` (the redirect the auth window catches); the window
adds the local token to its requests to the local backend. No `besser://` protocol is registered:
nothing leaves the app, so there is no deep link to hijack.

**Where the sign-in is kept.** Since 9.0.0 the editor keeps the session id in `localStorage`
(`besser_github_session`, with `github_username` and a timestamp), shared by every window of the
app's origin and kept across restarts until the backend's one-day session ends; the local backend
keeps its sessions in memory, so after a restart of the app (or of the services) a stored local
session is rejected and the editor offers *Reconnect*. The auth window's partition keeps GitHub's
own sign-in cookies. **Sign-out** (the editor's GitHub menu) clears the editor's keys, tells the
backend (`/github/auth/logout`), and asks the app (`signOutOfGitHub`, IPC `besser:github-sign-out`,
editor only) to clear the auth partition and close a sign-in in progress, so the next sign-in asks
GitHub for an account instead of silently reusing the last one.

Verified on Linux with a stubbed OAuth backend (`deliverables/completion/harness/github-signin.cjs`:
approve → signed in, deny → `access_denied`, closing the window → cancelled, a `file:` link in the
auth window blocked; `deliverables/update-2026-12-08/harness/desktop-update.cjs github`: the editor's
Connect GitHub → auth window → `besser_github_session` set, Sign Out → the three keys and the auth
partition's cookies gone, logout sent). The local-backend variant is unit-tested only (it needs a
registered app).

## Test links and the app preview

9.0.0 deploys a project's web app to a test link and shows it beside the editor
(`AppPreviewPanel`, an iframe). The BESSER backend does not serve those apps: it uploads them to a
separate **app host** server (BESSER `services/deployment/app_host.py`, configured with
`BESSER_APP_HOST_URL` / `BESSER_APP_HOST_TOKEN`), which runs each app in a sandbox and serves it at
`https://<name>.<apps domain>`. The bundled backend has no app host (`/github/app/capabilities` says
`app_host: false`; `/app-host/*` answers 503 "Test links are not configured on this server", behind
the local token like every route). So in local mode the Deploy and More menus show **Get a test
link** disabled with "Not with the backend on this computer: test links need a BESSER app host", and
the preview panel and the "Changes go to" chip never appear. Nothing runs in Docker or on the user's
machine for this. With the hosted backend (or a backend whose server has an app host) the links are
`https:` URLs, which the CSP's `frame-src 'self' https:` already allows; no plain-http origin is
added to the CSP.

## Project files

`.besser` is registered with the OS (electron-builder `fileAssociations`). A `.besser` file is
exactly the webapp's JSON project export, so it opens in the web editor's _Import_ too, and
File › Open accepts `.json` exports. Files arrive from `open-file` (macOS), the command line
and `second-instance` (Windows/Linux), File › Open and Open Recent; they are queued until the
editor has subscribed (`onOpenProjectFile`), then imported as a new project, which the editor ties
to its file (`associateProjectFile`, accepted only for a path the app opened). Save writes to a
project's file without asking, also after a restart: `settings.json` keeps `projectFiles`
(project id → path and the content fingerprint saved, the 50 most recent) next to `recentFiles`
(File › Open Recent). A remembered file whose folder is gone makes Save ask again.

**Reopening a project's file.** One project per file: linking a project to a path drops any other
project's link to it. When a file that is already linked arrives (Open Recent, File › Open, the
OS, the command line), the main process says so (`linkedProject: { projectId, fileChanged }`)
and the editor switches to that project instead of importing a copy
(`app/hooks/openDesktopProjectFile.ts`). `fileChanged` compares the file's SHA-256 with the one
recorded when the app last wrote or read it (`projectFiles[id].fileHash`). Unchanged: the
editor just switches; the project in the app may be newer than the file, which the save-before-quit
question covers. Changed (edited elsewhere, or a record from an older build without a hash): the
editor asks *Load the file* (the file's content replaces the project's, same project id and link)
or *Keep the app's version* (switch, change nothing). A linked project that was deleted from the
app is imported again as before.

**Save before quit.** Projects always survive a quit (the editor keeps them in its own storage);
what can go stale is the file. Before quitting, or closing the editor window, the main process
asks the editor which projects with a file differ from it (`projectFingerprint`: name,
description, diagrams and settings; not timestamps or which diagram is open). If any do, it asks
*Save / Don't Save / Cancel*; Save writes the files it was handed, Cancel keeps the app open. An
editor that does not answer within 3 s does not hold the quit.

## Security

- `contextIsolation: true`, `sandbox: true`, `nodeIntegration: false`, no `<webview>`.
- The preload exposes one frozen object; listeners never see `IpcRendererEvent`. Every IPC
  handler checks the sender frame's origin (`app://besser` or the dev server for the editor
  API, `app://desktop` for the Settings API).
- The `app://besser` responses carry the same Content-Security-Policy as the Express server
  (`packages/server/src/main/security-headers.ts`): no inline script; `connect-src` lists the
  active backend and agent. Desktop pages get a stricter one.
- Navigation is limited to the app's own origins; `http(s)`/`mailto` links open in the
  system browser, anything else is dropped. Permissions are granted only to the app origin
  (clipboard, microphone for the assistant's voice input, fullscreen).
- `revealInFolder` only reveals paths the app opened or saved.
- **Local token** (`src/backend/localToken.ts`): the sidecars listen on 127.0.0.1, where any local
  process could call them. At every launch the main process creates a random 32-byte token and
  passes it to both sidecars as `BESSER_LOCAL_TOKEN` (on their stdin, _Secrets on stdin_); its own `/health` checks send it as
  `X-BESSER-Local-Token`. Only the editor window gets it, as `window.besserDesktop.runtime.localToken`
  (the Settings/About pages and `getRuntimeInfo` never do). The webapp
  (`shared/api/localServiceAuth.ts`) adds the header to every request to the _local_ backend
  (apiClient, which carries the traceability endpoints `/traceability/*` too, the SSE streams, the
  raw GitHub/Spec-Driven fetches, the run card's Finish now included; a run cancel on unload uses a
  keepalive fetch instead of a beacon, which cannot carry headers) and `token=<token>` to the local
  agent's and the local backend's WebSockets, and to nothing else (not the hosted services, not a
  custom backend URL). The token lives in memory only and appears in no log or argument list. A
  backend or agent that does not know the variable ignores it, so older runtimes keep working.

## Auto-update

electron-updater with the GitHub provider (`BESSER-PEARL/BESSER-Web-Modeling-Editor`). It is
off in development and unpackaged runs, and on Linux outside the AppImage/deb. Packaged apps
check 15 s after start (setting _Check for updates on start_) and from Help › Check for
Updates…; downloads install on quit.

electron-updater reads the **latest published release** of the repository and expects its
`latest*.yml` files there. Until a release carries them (no desktop release yet, or a release
without the desktop files), the check is quiet: one log line, no error, and Help › Check for
Updates… says that no desktop release has been published yet (`no-release`). Other failures
(offline, a checksum mismatch) are still reported.

**Release checklist** (a release is what installed apps update to):
1. **Pin the bundled sources** in a reviewed pull request: set `besser.commit` and `agent.commit` in
   `packages/desktop/runtime-sources.json` to full 40-character SHAs of the BESSER and
   modeling-agent commits this editor was tested with (last end-to-end run, 2026-12-08: BESSER
   `682abf4fc6aa16d36563b44f1300d18b65d183b6` and modeling-agent
   `b300fac4b0604de74076ee98525f06d5ecee3078`, both local commits at the time). Both commits must be on GitHub (the release
   job fetches them from `BESSER-PEARL/BESSER` and `BESSER-PEARL/modeling-agent`) and carry
   `requirements-desktop.lock`. Check offline:
   `node packages/desktop/scripts/bundle-python.mjs --release --check-sources` prints the two
   sources, and fails (exit 1) while either is `null`, short, or a branch name.
2. Set `packages/desktop/package.json`'s `version` to the tag's version (electron-updater compares
   it; the workflow refuses a tag that does not match).
3. **Dry run**: Actions › Desktop release › Run workflow, _publish_ unticked. It builds the three
   OSes and keeps the installers as workflow artifacts for 14 days. Install each one and check at
   least: the editor opens with "Local backend running (bundled runtime)" in Settings, a template
   loads, a code generation downloads, the assistant connects, and with _Record traces_ on (the
   Traceability page) the template and the generation appear in its timeline.
4. Push the `v<version>` tag: `desktop-release.yml` builds again and uploads the installers
   **and** `latest.yml`, `latest-mac.yml`, `latest-linux.yml` (+ `.blockmap`s) to a draft release.
5. Check the draft has all of them, then publish it (a draft is invisible to the updater). Every
   later `v*` release of this repository must carry them too: a release without them becomes the
   "latest" one and stops updates until the next one that has them (or publish desktop builds from
   a separate repository/channel and point `publish` there).
6. Secrets (repository settings, all optional; without them the build is unsigned):
   `MAC_CSC_LINK` + `MAC_CSC_KEY_PASSWORD` (Developer ID Application certificate, base64 .p12);
   `APPLE_ID` + `APPLE_APP_SPECIFIC_PASSWORD` + `APPLE_TEAM_ID` (notarization; only used when the
   macOS certificate is set); `WIN_CSC_LINK` + `WIN_CSC_KEY_PASSWORD` (Authenticode, base64 .pfx);
   `DESKTOP_GITHUB_CLIENT_ID` + `DESKTOP_GITHUB_CLIENT_SECRET` (a dedicated OAuth App for GitHub
   sign-in with the bundled backend). `GITHUB_TOKEN` is provided by Actions.
7. Keep `BESSER_ENABLE_CLAUDE_CODE_PROVIDER` / `BESSER_ENABLE_CODEX_PROVIDER` at `0` in the
   workflow until each vendor has approved the integration (_Assistant engine_, above).

**Never run before a first release**: the workflow itself on GitHub, any macOS or Windows build
or install (the launcher's Job object, the entitlements, signing, notarization, the NSIS
installer, the x64 cross-install on an arm64 Mac), and electron-updater against a published
release. Linux x64 (AppImage, deb, unpacked) was built and run end to end from a local checkout
of both sources.

## Releases and signing

`.github/workflows/desktop-release.yml` builds on macOS, Windows and Ubuntu runners. A `v*`
tag matching `packages/desktop/package.json`'s version uploads the installers to a draft
release of that tag; a manual run keeps them as workflow artifacts (or publishes a draft
when _publish_ is ticked). Either way the bundled BESSER and modeling-agent commits must be
explicit (the `besser_ref` + `agent_ref` inputs, or `runtime-sources.json`); the run fails at its
first step otherwise. Before tagging, pin the commits that match this editor in that file.

Signing is optional (unsigned builds work but show Gatekeeper/SmartScreen warnings). Add
these repository secrets to enable it:

| Secret                                                     | Used for                                            |
| ---------------------------------------------------------- | --------------------------------------------------- |
| `MAC_CSC_LINK`, `MAC_CSC_KEY_PASSWORD`                     | Developer ID Application certificate (.p12, base64) |
| `APPLE_ID`, `APPLE_APP_SPECIFIC_PASSWORD`, `APPLE_TEAM_ID` | notarization (turned on when `APPLE_ID` is set)     |
| `WIN_CSC_LINK`, `WIN_CSC_KEY_PASSWORD`                     | Authenticode certificate (.pfx, base64)             |

## Icons

`build-resources/icon.png` (1024²), `icon.ico` and `icons/*.png` are generated from the class
box mark of `docs/source/_static/besser_logo_light.png` by `npm run icons` (ImageMagick).
electron-builder derives the macOS `.icns` from `icon.png`.

## Proxies

Electron 45 has no install script: `npm install` / `npm ci` fetch only the small `electron`
npm package, never the ~100 MB binary, so the web build, the Docker image and BESSER's
`frontend-build` job download nothing from Electron. The binary is fetched on first use, when
something requires `electron` (`npm run dev:desktop`, `npm start` here) or by
`npx install-electron`; electron-builder downloads its own copy when packaging. Behind a proxy:
`ELECTRON_GET_USE_PROXY=1 GLOBAL_AGENT_HTTPS_PROXY=$HTTPS_PROXY npm run dev:desktop`.
`test/electronInstall.test.ts` fails if an Electron upgrade brings an install-time download
back; then set `ELECTRON_SKIP_BINARY_DOWNLOAD=1` in the Dockerfile and the non-desktop CI jobs.

## Follow-ups

- **Third-party requests from the GUI editor.** The app makes none in local mode, except two that
  come from the webapp's GUI editor: GrapesJS loads its icon font from
  `cdnjs.cloudflare.com/ajax/libs/font-awesome/4.7.0/` whenever the GUI editor opens (allowed by
  both CSPs, `GRAPESJS_ICONS`; there since the first desktop build), and a GUI variant that uses a
  readability font (`hyperlegible`, `lexend`, `dyslexia`, `fredoka`) asks for stylesheets on
  `fonts.googleapis.com` and `cdn.jsdelivr.net` (`READABILITY_FONT_STYLESHEETS`, new with the
  2026-12-02 update). The CSP blocks the second pair, so nothing leaves the machine, the console
  shows two CSP errors, and the variant falls back to the next font of its stack (Comic Sans MS,
  Verdana). Self-hosting both (`font-awesome@4.7.0`, `@fontsource/{atkinson-hyperlegible,lexend,
  fredoka,opendyslexic}`) in the webapp, as the editor's own fonts are, would close both.
- **GUI read-aloud audio** uses the backend's TTS settings (`BESSER_GUI_TTS_PROVIDER`, default
  OpenAI with the key described under _The assistant's API key_; `piper` with a local Piper
  service via `BESSER_GUI_TTS_URL`, set in the environment the app is started from). Settings has
  no field for them.
- **Personalization recommendations** (_Personalization overview › Recommend Personalization_)
  need a GitHub session on the backend, also for the rule-based method; with the bundled backend
  that means the build's own OAuth App (_GitHub sign-in_), otherwise the dialog says "Sign in to
  GitHub to use recommendations."

- **Bundled runtime, untested here**: the macOS (arm64, and x64 cross-installed on arm64) and
  Windows runtimes are only built by `desktop-release.yml`; their first run needs checking. An
  Apple Silicon app was built on Linux and checked statically (_Building the macOS app on Linux_),
  never launched. On
  macOS, notarization signs every Mach-O file in `resources/runtime` under the hardened runtime
  with `build-resources/entitlements.mac.plist` (JIT, unsigned executable memory, library
  validation off for the wheels' native modules, microphone); **untested** without an Apple
  identity: drop an entitlement the first notarized build proves unnecessary.
- **Installer and update size**: the runtime adds several hundred MB, and electron-updater
  downloads the whole installer for each update (no differential updates for AppImage/NSIS
  with this much binary content). Shipping the runtime as a separately versioned download
  would make app updates small again.
- The agent's site still carries what BAF imports at module level but never uses here
  (streamlit → pyarrow, chromadb's onnxruntime and kubernetes clients): stubbing those would
  save a few hundred MB.
- **The Spec-Driven Agent's tools on a launcher's `PATH`**: an app started outside a shell does not
  see `node`/`npm`/a browser installed through a shell profile (nvm, Homebrew), and the screen check
  never looks in `/Applications` on macOS. Giving the backend the login shell's `PATH` (as other
  Electron apps do) and pointing BESSER at the installed Chrome would make the Spec-Driven Agent's
  builds and screen check work there; until then they say they did not run.
- The Express server's assistant rate limiter (`/api/uml-agent/rate-limit/check`) does not
  exist in the app; the assistant falls back to its client-side limiter.
- Code signing/notarization certificates; Apple Silicon/Intel universal build if wanted.

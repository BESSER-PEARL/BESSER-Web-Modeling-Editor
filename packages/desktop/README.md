# BESSER desktop app (`@besser/desktop`)

An Electron shell around the BESSER Web Modeling Editor. It serves the production webapp
build from disk, starts the BESSER FastAPI backend from a local Python install as a sidecar
process, and falls back to the hosted backend (`https://editor.besser-pearl.org/besser_api`)
when no local BESSER is available.

```
┌──────────────────────────── Electron main process (dist-electron/main.cjs) ───────────────────────────┐
│ single-instance lock · app menu · settings.json · window-state.json · logs/ (main.log, backend.log)   │
│                                                                                                        │
│  BackendManager ──spawn──▶ python -m besser.utilities.web_modeling_editor.backend.cli                  │
│   discover Python → pick port → poll GET /health → restart w/ backoff → kill tree on quit              │
│                                     (127.0.0.1:<port>, CORS_ORIGINS=app://besser,…)                    │
│                                                                                                        │
│  app:// protocol ── app://besser/…  → dist-webapp/ (SPA fallback, CSP header)                          │
│                  └─ app://desktop/… → static/ (settings, about, splash)                                │
│  CORS bridge (webRequest) for editor.besser-pearl.org: Origin app://besser ⇄ the web editor's origin   │
│  electron-updater (GitHub releases, packaged builds only)                                              │
└───────────────┬───────────────────────────────────────────────────────────────────────────┬────────────┘
                │ IPC (sender-origin checked)                                                │
   ┌────────────▼──────────────── editor window (sandbox, contextIsolation) ─┐   ┌─────────▼───────────┐
   │ preload.cjs → window.besserDesktop { runtime, backend status, files, …} │   │ Settings / About     │
   │ webapp: constant.ts reads besserDesktop.runtime for BACKEND_URL and     │   │ pagesPreload.cjs →   │
   │ UML_BOT_WS_URL; app/hooks/useDesktopBridge.tsx handles menu + files     │   │ window.besserSettings│
   └─────────────────────────────────────────────────────────────────────────┘   └─────────────────────┘
```

## Commands

Run from the repository root.

```bash
npm install                     # also downloads the Electron binary (see "Proxies" below)
npm run dev:desktop             # webapp Vite dev server on :8080 + Electron pointed at it
npm run build:desktop           # webapp in desktop mode → packages/desktop/dist-webapp, then main/preloads
npm run dist:desktop            # build:desktop + installers for the current OS into packages/desktop/release/

npm run lint --workspace=@besser/desktop
npm run typecheck --workspace=@besser/desktop
npm test --workspace=@besser/desktop          # Vitest, pure logic + a BackendManager run with a fake backend
npm start --workspace=@besser/desktop         # build main/preloads and launch against dist-webapp/
```

The webapp production build needs more than Node's default heap on small machines:
`NODE_OPTIONS=--max-old-space-size=6144 npm run build:desktop`.

Per platform, `npm run dist:desktop` produces:

| OS | Output (in `release/`) | Notes |
|----|------------------------|-------|
| macOS | `BESSER-<v>-mac-arm64.dmg`, `…-x64.dmg` (+ zips for updates) | build on a Mac; unsigned unless `CSC_LINK` is set |
| Windows | `BESSER-<v>-win-x64.exe` (NSIS, per-user, choosable directory) | build on Windows (or Linux with Wine) |
| Linux | `BESSER-<v>-linux-x86_64.AppImage`, `BESSER-<v>-linux-amd64.deb` | |

`npx electron-builder --config electron-builder.yml --dir` (from `packages/desktop`) builds an
unpacked app quickly for testing.

## Backend modes

Settings (File › Settings…, or ⌘, / Ctrl+,) picks one:

- **Automatic** (default): run the backend locally when a Python with BESSER is found, else
  use the hosted backend and say so in a notice in the editor and in Settings.
- **Local only**: same discovery; if it fails the app still falls back, with a warning.
- **Hosted**: always `https://editor.besser-pearl.org/besser_api`.

Python discovery order (first one that passes wins), each verified by running a probe script
that imports `besser`, then `fastapi` and `uvicorn`:

1. the *Python interpreter* setting
2. the `BESSER_PYTHON` environment variable
3. `.venv/` then `venv/` in the *BESSER checkout* setting
4. `python3`, `python` on `PATH` (`python`, `py -3`, `python3` on Windows)

The backend is started as `<python> -m besser.utilities.web_modeling_editor.backend.cli
--host 127.0.0.1 --port <port>` (the `besser-wme-backend` entry point) in
`<userData>/backend/`, with `CORS_ORIGINS` set to the app origin, the Vite dev server and the
backend's own defaults. Ports 19000–19002 are tried first, then any free port. The app polls
`GET /health` until it answers `{"status":"ok"}` (90 s at most) while the window shows a
splash; a crash restarts it after 1 s, 2 s, 4 s, … (30 s cap), and after 5 crashes in a row
the app switches to the hosted backend and reloads the window. On quit the whole process
tree gets SIGTERM, then SIGKILL after 4 s (`taskkill /T [/F]` on Windows).

Environment overrides, mostly for development:

| Variable | Effect |
|----------|--------|
| `BESSER_PYTHON` | Python to try after the setting |
| `BESSER_DESKTOP_BACKEND_URL` | use this already-running backend, e.g. `http://localhost:9000/besser_api` |
| `BESSER_DESKTOP_AGENT_WS_URL` | modeling agent WebSocket (the setting wins) |
| `BESSER_DESKTOP_DEV_SERVER_URL` | load the renderer from this Vite dev server (set by `dev:desktop`) |
| `BESSER_DESKTOP_WEBAPP_DIR` | serve the webapp from another build directory |
| `BESSER_DESKTOP_USER_DATA` | use another profile directory (tests, screenshots) |
| `BESSER_DESKTOP_DISABLE_UPDATES=1` | never check for updates |

### The hosted backend and the app origin

The hosted backend's CORS allow-list and the modeling agent's WebSocket only accept
`https://editor.besser-pearl.org`. For requests to that host only, the main process rewrites
the outgoing `Origin` from `app://besser` to the web editor's origin and the returned
`Access-Control-Allow-Origin` back to `app://besser` (`src/protocol/corsBridge.ts`). A cleaner
long-term fix is to add `app://besser` to the hosted services' allow-lists
(`CORS_ORIGINS` in BESSER's deployment, and the agent's origin check); the bridge can then go.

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

## Project files

`.besser` is registered with the OS (electron-builder `fileAssociations`). A `.besser` file is
exactly the webapp's JSON project export, so it opens in the web editor's *Import* too, and
File › Open accepts `.json` exports. Files arrive from `open-file` (macOS), the command line
and `second-instance` (Windows/Linux), File › Open and Open Recent; they are queued until the
editor has subscribed (`onOpenProjectFile`), then imported as a new project. Save remembers the
path per project for the session; recent files live in `settings.json`.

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

## Auto-update

electron-updater with the GitHub provider (`BESSER-PEARL/BESSER-Web-Modeling-Editor`). It is
off in development and unpackaged runs, and on Linux outside the AppImage/deb. Packaged apps
check 15 s after start (setting *Check for updates on start*) and from Help › Check for
Updates…; downloads install on quit.

electron-updater reads the **latest published release** of the repository and expects its
`latest*.yml` files there. The repository's existing releases do not carry them, so until the
first desktop release is published, the check reports an error (harmless). Every later editor
release must carry the desktop installers, or installed apps will not find updates.

## Releases and signing

`.github/workflows/desktop-release.yml` builds on macOS, Windows and Ubuntu runners. A `v*`
tag matching `packages/desktop/package.json`'s version uploads the installers to a draft
release of that tag; a manual run keeps them as workflow artifacts (or publishes a draft
when *publish* is ticked).

Signing is optional (unsigned builds work but show Gatekeeper/SmartScreen warnings). Add
these repository secrets to enable it:

| Secret | Used for |
|--------|----------|
| `MAC_CSC_LINK`, `MAC_CSC_KEY_PASSWORD` | Developer ID Application certificate (.p12, base64) |
| `APPLE_ID`, `APPLE_APP_SPECIFIC_PASSWORD`, `APPLE_TEAM_ID` | notarization (turned on when `APPLE_ID` is set) |
| `WIN_CSC_LINK`, `WIN_CSC_KEY_PASSWORD` | Authenticode certificate (.pfx, base64) |

## Icons

`build-resources/icon.png` (1024²), `icon.ico` and `icons/*.png` are generated from the class
box mark of `docs/source/_static/besser_logo_light.png` by `npm run icons` (ImageMagick).
electron-builder derives the macOS `.icns` from `icon.png`.

## Proxies

Electron's binary is downloaded by its postinstall script. Behind a proxy:
`ELECTRON_GET_USE_PROXY=1 GLOBAL_AGENT_HTTPS_PROXY=$HTTPS_PROXY npm install`. CI sets
`ELECTRON_SKIP_BINARY_DOWNLOAD=1` where Electron is not run.

## Follow-ups

- **Bundle a Python runtime** so the app works offline without a user Python. Options: a PyInstaller one-folder build of `besser-wme-backend`
  (simplest; one per OS/arch, built in the release matrix, shipped via `extraResources` and
  started directly instead of `python -m …`), or python-build-standalone plus a
  pre-installed `site-packages` (larger, but keeps `pip` for plugins). Discovery would try the
  bundled runtime first; expect +150–300 MB per installer (BESSER's backend pulls in Django,
  pygit2, openai, anthropic, rdflib, pyshacl…).
- GitHub sign-in: the OAuth callback returns to the web editor, not the app. Needs a
  `besser://` deep link (electron-builder `protocols`) and backend support for it.
- The Express server's assistant rate limiter (`/api/uml-agent/rate-limit/check`) does not
  exist in the app; the assistant falls back to its client-side limiter.
- Code signing/notarization certificates; Apple Silicon/Intel universal build if wanted.
- Save tracks the file path per project only for the session; persisting it (e.g. in the
  project's settings) would make Save after a restart write to the same file.

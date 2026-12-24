---
name: verify
description: Verify an editor change end to end before calling it done - targeted tests, the CI gates, and the changed screen used in a real browser at desktop and phone width, with one case that should fail. Use after any code change and before opening a PR.
---

# Verify a change

Unit tests run in jsdom, which has no layout: they pass while a button is off the screen or a dialog covers the
canvas. For each change: run the checks below, use the changed screen in a browser, try one input that should be
refused, and show the output.

## 1. Environment

`npm ci` from the repo root, with the Node version in `.nvmrc`. The browser tests need the browser build of the
installed Playwright: `npx playwright install chromium`. Without it every spec fails in 1 ms with "Executable
doesn't exist", which is not a test failure.

## 2. Static gates (what CI runs, about 2 minutes)

```bash
npm run lint                                   # webapp + server: errors fail, the many warnings do not
npm run lint --workspace=@besser/wme           # library
npm run typecheck                              # no more errors than the baseline in scripts/typecheck.mjs
npm run i18n:check                             # fails on keys English does not have; missing translations only warn
npm run api:types --workspace=webapp && git diff --exit-code -- packages/webapp/src/main/shared/api/generated/
```
Use `npm run typecheck`, not `npx tsc -p packages/webapp`: that one fails on a clean checkout (the baseline error).

## 3. Tests, narrowest first

```bash
npm test --workspace=webapp -- <path of the test file, from packages/webapp>
npm test --workspace=webapp                    # about 300 files; CI splits it with --shard=1/3
npm test --workspace=@besser/wme               # library, about 2 minutes
npm test --workspace=server                    # seconds
```
A failure that is not in a file you touched: run it again alone, on `origin/develop` too, before calling it yours
or flaky.

## 4. Use it in a browser

Run the dev server of **this checkout on its own port**. Playwright's config reuses whatever already answers on
:8080, so with another checkout's server there it tests that code and passes or fails for the wrong reason.

```bash
cd packages/webapp
npx vite --host 127.0.0.1 --port 8123 --strictPort      # in the background; stop it when done
```

```bash
cd packages/webapp
export LIVE_E2E_BASE_URL=http://127.0.0.1:8123           # stops the config from starting or reusing :8080
export PLAYWRIGHT_BASE_URL=http://127.0.0.1:8123         # where the specs go
npx playwright test smoke <spec of the changed area> --trace off
```
`tests/e2e/README.md` lists what each spec covers. They need no backend. `smoke` takes seconds, `gui-panel-phone`
about 4 minutes.

Then open the changed screen yourself, with a browser tool or a short script, and look at a screenshot:

- at 1366 px and at 390 px wide, light and dark; for new text, also in German or French (longer words);
- do what the user does (click, type, reload: does the change survive?), and read the browser console;
- failing case: an invalid file, an empty name, a request the backend refuses. The user must see a message that says
  what happened, not a silent stop.

Generating, converting and validating need the backend on :9000
(`python -m besser.utilities.web_modeling_editor.backend.backend` in a BESSER checkout). For the assistant, see the
`verify` skill of the modeling-agent repo. `smart-gen-vibe-live` starts a real generation: ask first.

## 5. Build (dependencies, Vite config, lazy imports, server)

```bash
NODE_OPTIONS=--max-old-space-size=4096 npm run build
npm run build --workspace=@besser/wme
```

## Report

State which commands ran and their result lines, what you did in the browser and at which widths, and anything you
skipped (and why). Name any step that was slow or flaky so it can be fixed here.

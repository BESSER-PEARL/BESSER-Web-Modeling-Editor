# WME test catalogue

A single place to read **what is tested** for the Web Modeling Editor UI and the
natural-language generation flows.

The test surfaces:

| Surface                      | Tech                         | Location                                                    | What it proves                                                                                                                                                                            |
| ---------------------------- | ---------------------------- | ----------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **UI end-to-end**            | Playwright (Chromium)        | `packages/webapp/tests/e2e/*.spec.ts`                       | Real browser drives the app shell, navigation, project lifecycle, settings, theme, deploy contract.                                                                                       |
| **Component / logic**        | Vitest (jsdom)               | `packages/webapp/src/**/__tests__/`                         | Assistant routing, Spec-Driven Agent SSE/Redux/dialogs, BYOK dialog — in isolation (mocked).                                                                                              |
| **NL-generation matrix**     | Python WS probe              | `modeling-agent/tests/live/test_nl_generation_scenarios.py` | Live agent routes real NL phrasings ("generate a database", …) to the right generator.                                                                                                    |
| **Free-tier generation E2E** | Python (live SSE)            | `BESSER/tests/live/test_vibe_free_e2e.py`                   | Real keyless free-tier Spec-Driven generation against a running backend produces the expected artifact (a backend app; Rust classes). Asserts output is produced — **not** that it boots. |
| **Agentic interface BDD**    | Behave + Playwright (Python) | `packages/webapp/tests/e2e/features/`                       | Full browser E2E via Gherkin scenarios: walks the agentic interface to generate databases, JSON schemas, web apps, and 9 further artifact types against the **local** app.                |

---

## 1. Playwright E2E specs (`tests/e2e/`)

Run from the **webapp** workspace:

```bash
npm run test:e2e --workspace=webapp        # headless
npm run test:e2e:ui --workspace=webapp     # interactive
```

Auto-starts Vite on :8080 (`playwright.config.ts`). Apart from the gated live smoke,
no spec needs the backend: the ones that touch it mock their routes, and the rest
run with it down. Shared project-hub helpers live in
`helpers/project.ts`. Each spec's top-of-file JSDoc comment is the authoritative
description; summarised here:

| Spec                          | Scenario                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `smoke.spec.ts`               | App boots; first-run "Model it / Describe it" chooser appears; create a blank project; shell + sidebar render; switch diagram type; header menus present.                                                                                                                                                                                                                                                                                  |
| `project.spec.ts`             | Project lifecycle: create with metadata, localStorage persistence across reload, reopen hub, list/switch projects, rename, import entry, hub back-button.                                                                                                                                                                                                                                                                                  |
| `navigation.spec.ts`          | Sidebar diagram-type icons load each editor; Settings nav; sidebar collapse/expand; File/Generate/Deploy/Help dropdowns; theme toggle.                                                                                                                                                                                                                                                                                                     |
| `class-diagram.spec.ts`       | Class Diagram editor: canvas renders, create a class by dragging it from the palette (stored as a v4 node, survives reload) and by clicking palette items, **Generate menu shows generator categories** (Web/Database/OOP/Schema), identity panel.                                                                                                                                                                                         |
| `settings.spec.ts`            | Project Settings: layout, edit name/description, toggle "Show Instanced Objects" / "Show Association Names", Export present, diagram-tab visibility.                                                                                                                                                                                                                                                                                       |
| `er-notation.spec.ts`         | Class-diagram notation UML↔ER toggle, persistence to `besser-standalone-settings`, survives reload, ER rendering (#508).                                                                                                                                                                                                                                                                                                                  |
| `theme.spec.ts`               | Dark/light toggle: `dark` class + `data-theme` on `<html>`, persistence, aria-label.                                                                                                                                                                                                                                                                                                                                                       |
| `github-deploy.spec.ts`       | Deploy contract: mocks GitHub auth + `deploy-webapp`, asserts the POST body carries the V2 `projectExport` envelope (v `2.0.0`, ISO `exportedAt`, non-empty `diagrams`).                                                                                                                                                                                                                                                                   |
| `smart-gen-free-tier.spec.ts` | **Assistant → generate, end to end (mocked).** Mocks the assistant WebSocket (injects `trigger_smart_generator`), the config endpoint (advertises the free tier), and the generation SSE (canned start/phase/done). Opens a project, sends a prompt, and asserts the run POSTs `provider:'free'` with **no** `api_key`/`base_url`, reaches completion, and never shows the "no API key — did not run" message. Deterministic; safe for CI. |
| `smart-gen-full-flow.spec.ts` | **Scripted conversation (mocked).** Request → class model on the canvas → GUI choice → the app pauses to ask before generating → the user asks → free-tier generation completes.                                                                                                                                                                                                                                                           |
| `smart-gen-vibe-live.spec.ts` | **Full pipeline, no mocks (gated live smoke).** Create a project → describe an app so the agent **models** a class diagram → the Spec-Driven Agent generates it on the **keyless free tier** → asserts it finishes. Slow and non-deterministic; gated behind `RUN_LIVE_E2E=1`. Targets `http://localhost:8080` unless `LIVE_E2E_BASE_URL` is set.                                                                                          |

**Limits of `smart-gen-free-tier.spec.ts`:** it guards the happy-path free run
and the wire contract, but runs against the Vite dev server, so it cannot catch
dialog timing races that only show up in a production build (the
`completedRef` guard in `SpecDrivenKeyDialogHost.tsx` covers one such race —
keep it). Running Playwright against `vite build` + preview would close that gap.

## 2. Vitest logic tests (`src/**/__tests__/`)

```bash
npm run test --workspace=webapp
```

Assistant routing (`features/assistant/.../suggestedActionRouting.test.ts`,
`AssistantClient.*.test.ts`), the Spec-Driven Agent (`features/spec-driven/**`:
trigger, SSE client, Redux slice, run-mode, key dialog host), the shared BYOK dialog,
and chatbot-kit UI.
These mock React/Redux/SSE — they don't drive a real browser or backend.

## 3. NL-generation scenario matrix (agent-side)

Drives the **live** agent WebSocket with the exact phrasings users type and
asserts each routes to an acceptable generator (and never a forbidden one — e.g.
"generate a database" must never hit `django`).

```bash
# standalone (prints a table, exits non-zero on failure — deploy-gate friendly)
cd modeling-agent
AGENT_WS_URL=ws://localhost:8765 REPEATS=3 \
  python tests/live/test_nl_generation_scenarios.py

# or via pytest (skipped unless explicitly enabled)
RUN_LIVE_AGENT_TESTS=1 python -m pytest tests/live/test_nl_generation_scenarios.py
```

Scenarios (see the file for the authoritative list + accept/forbid sets): only a
database, the database, SQL schema, SQLAlchemy models, backend, database+backend,
full web app, django, pydantic. The classifier is non-deterministic, so each is
probed `REPEATS` times against a pass threshold; any hit on a forbidden generator
fails it outright. Add new rows to `SCENARIOS`.

Deterministic companion (no live agent, runs in normal CI):
`modeling-agent/tests/test_generation_handler.py` pins the handler/dispatch logic
— e.g. switching from a pending Django configuration to a database request.

## 4. Free-tier generation E2E (backend live)

Drives the whole Spec-Driven generation pipeline over the backend SSE endpoint
(`provider="free"`) with a golden class model, and asserts the keyless free tier
completes and produces the expected artifact:

- **full app** — model → a FastAPI backend (`main_api.py`, `pydantic_classes.py`, …);
- **rust** — model → a `.rs` file with structs.

```bash
# pytest (skipped unless enabled) — slow, a few minutes per case
RUN_LIVE_FREE_E2E=1 python -m pytest BESSER/tests/live/test_vibe_free_e2e.py -s

# standalone demo runner (prints PASS/FAIL summary, non-zero exit on failure)
python BESSER/tests/live/test_vibe_free_e2e.py
```

**Scope on purpose:** asserts _generation produced the right kind of output_, not
that the produced app _runs_, so a flaky fidelity gate does not block these
plumbing checks.

## 5. Behave BDD E2E tests (`features/`)

Gherkin scenarios that drive the **agentic interface** in a real Chromium browser via
Behave + Playwright. By default they target the **local app** at `http://localhost:8080`
(start the full stack — frontend + backend — before running).

### Setup

```bash
# Install Python dependencies (from the e2e/ directory)
pip install -r requirements.txt
# Install Playwright's Chromium browser
playwright install chromium
```

### Running

```bash
# Run from tests/e2e/
cd packages/webapp/tests/e2e

# All agentic scenarios (headless, local app)
behave features/agentic_interface.feature

# Headed (visible browser) — useful for debugging
behave -D headless=False features/agentic_interface.feature

# Run a specific tag
behave --tags @database features/agentic_interface.feature

# Override the target URL (e.g. a deployed stack)
behave -D base_url=https://<your-deployment>/ features/agentic_interface.feature

# Increase timeout for slow backends (seconds, default 420)
behave -D agent_timeout=600 features/agentic_interface.feature
```

Failed steps automatically capture a full-page screenshot to `artifacts/FAILED_<step>.png`.
Downloads land in `downloads/`.

### Scenarios

| Tag           | Scenario                                     | What it proves                                                                                                                                                                                                                                         |
| ------------- | -------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `@database`   | Generate and download a database             | Describes a hospital management system, requests a database, answers dialect prompt ("sqlite"), asserts a `.sql` or `.py` file is downloaded.                                                                                                          |
| `@jsonschema` | Generate and download a JSON Schema          | Describes the same system, picks the suggested JSON Schema artifact chip, answers mode prompt ("regular"), asserts download.                                                                                                                           |
| `@webapp`     | Generate and download a web app              | Describes a web app, answers the GUI-generation question ("Auto-generate"), asserts "Generate web app" chip appears as completion signal.                                                                                                              |
| `@generic`    | Generate `<artifact>` (9 parameterised rows) | Outline covering: **Django app**, **backend**, **REST API**, **Python classes**, **Java classes**, **Pydantic models**, **Smart Data Model**, **RDF vocabulary**, **Qiskit circuit** — each sends a tailored prompt and asserts a download is offered. |

---

## What runs automatically today

- **This repo's CI** (`.github/workflows/`) runs only the i18n checks.
- **The parent BESSER repo's CI** runs the backend `pytest` + `ruff` and the
  frontend lint + build.
- **Nothing runs Playwright or the NL-generation matrix automatically.** They are
  manual/local today. To gate a deploy on the NL matrix, run §3 as a step after
  deploy and fail the pipeline on a non-zero exit.

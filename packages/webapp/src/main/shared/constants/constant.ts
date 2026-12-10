/**
 * Read an environment variable at build time.
 *
 * Vite's `define` replaces **static** `process.env.X` references with literal
 * strings during the build.  A dynamic lookup like `process.env[key]` is NOT
 * replaced, so each variable must be accessed by its full static name.
 *
 * The helper below checks the Vite-injected value first, then falls back to
 * `import.meta.env` (useful during SSR or when `VITE_`-prefixed vars are used).
 */
const _env = (viteValue: string | undefined, metaValue: string | undefined): string | undefined => {
  if (typeof viteValue === 'string' && viteValue.length > 0) return viteValue;
  if (typeof metaValue === 'string' && metaValue.length > 0) return metaValue;
  return undefined;
};

export const APPLICATION_SERVER_VERSION = _env(process.env.APPLICATION_SERVER_VERSION, import.meta.env.VITE_APPLICATION_SERVER_VERSION);
export const DEPLOYMENT_URL = _env(process.env.DEPLOYMENT_URL, import.meta.env.VITE_DEPLOYMENT_URL);
// A dev build talks to the local backend unless `VITE_DEV_BACKEND_URL` names another one: the BESSER Lab
// preview serves the editor's dev server behind its own backend.
export const BACKEND_URL = import.meta.env.DEV
  ? _env(undefined, import.meta.env.VITE_DEV_BACKEND_URL) ?? 'http://localhost:9000/besser_api'
  : _env(process.env.BACKEND_URL, import.meta.env.VITE_BACKEND_URL);
export const SENTRY_DSN = _env(process.env.SENTRY_DSN, import.meta.env.VITE_SENTRY_DSN);
export const POSTHOG_HOST = _env(process.env.POSTHOG_HOST, import.meta.env.VITE_POSTHOG_HOST);
export const POSTHOG_KEY = _env(process.env.POSTHOG_KEY, import.meta.env.VITE_POSTHOG_KEY);
/** Google Analytics 4 property; gtag.js loads only after analytics consent (`lazy-analytics.ts`). */
export const GA_MEASUREMENT_ID = 'G-WEF3W8Y17C';
/** The webapp `package.json` version, injected at build time by `vite.config.ts`. */
export const EDITOR_VERSION = _env(process.env.EDITOR_VERSION, undefined);
/** The BESSER Lab editor (`LAB_BUILD=true` at build time); a public build is never the lab. */
export const LAB_BUILD = process.env.LAB_BUILD === 'true';
export const BASE_URL = `${DEPLOYMENT_URL}/api`;
export const NO_HTTP_URL = DEPLOYMENT_URL?.split('//')[1] || '';
export const WS_PROTOCOL = DEPLOYMENT_URL?.startsWith('https') ? 'wss' : 'ws';

const defaultBotWsUrl = import.meta.env.DEV
  ? 'ws://localhost:8765'
  : DEPLOYMENT_URL
    ? `${WS_PROTOCOL}://${NO_HTTP_URL}`
    : 'ws://localhost:8765';

export const UML_BOT_WS_URL = _env(process.env.UML_BOT_WS_URL, import.meta.env.VITE_UML_BOT_WS_URL) || defaultBotWsUrl;

// prefixes
export const localStoragePrefix = 'besser_';
export const localStorageDiagramPrefix = localStoragePrefix + 'diagram_';

// keys
export const localStorageDiagramsList = localStoragePrefix + 'diagrams';
export const localStorageLatest = localStoragePrefix + 'latest';
export const localStorageCollaborationName = localStoragePrefix + 'collaborationName';
export const localStorageCollaborationColor = localStoragePrefix + 'collaborationColor';
export const localStorageUserThemePreference = localStoragePrefix + 'userThemePreference';
export const localStorageSystemThemePreference = localStoragePrefix + 'systemThemePreference';
export const localStorageUserProfiles = localStoragePrefix + 'userProfiles';
export const localStorageAgentConfigurations = localStoragePrefix + 'agentConfigs';
export const localStorageAgentProfileMappings = localStoragePrefix + 'agentProfileMappings';
export const localStorageActiveAgentConfiguration = localStoragePrefix + 'agentActiveConfig';
export const localStorageAgentBaseModels = localStoragePrefix + 'agentBaseModels';
/**
 * Per-user default chosen on the first-run landing: `'model'` (low-code
 * canvas) or `'agent'` (agentic assistant). When set, the first-run flow skips
 * the mode-chooser and opens that workspace directly. Written only when the
 * user ticks "Remember my choice".
 */
export const localStoragePreferredInterface = localStoragePrefix + 'preferred_interface';
/**
 * Set once the "star us on GitHub" prompt has been shown, or once the app
 * learns the user already starred the repo. Keeps the prompt to one per browser.
 */
export const localStorageGitHubStarPrompted = localStoragePrefix + 'github_star_prompted';
/** '0' when the user turned off following new assistant messages (BESSER#854). */
export const localStorageAssistantAutoScroll = localStoragePrefix + 'assistant_autoscroll';
/**
 * BESSER version of the newest "What's new" entry the user has opened the
 * panel on; entries from later versions show as new.
 */
export const localStorageWhatsNewSeen = localStoragePrefix + 'whats_new_seen';
/** BESSER Lab build: the width in px the user dragged the docked conversation to. */
export const localStorageLabChatWidth = 'besser_lab_chat_width';
/**
 * @deprecated since v7.3.0 — kept for the cleanup migration only. Agent
 * runtime config (platform, intent-recognition technology, LLM
 * provider/model) now lives on the agent diagram itself
 * (`AgentDiagram.config`). The v3 storage migration deletes this top-level
 * key when present; do not read or write it.
 */
export const localStorageSystemConfig = localStoragePrefix + 'systemConfig';

// per-project deploy linkage (suffix: `<projectId>_<target>`)
export const localStorageDeployLinkedRepoPrefix = localStoragePrefix + 'deploy_linked_';
// the GitHub repo a project is linked to (suffix: `<projectId>`); see projectGitHubLink.ts
export const localStorageGitHubLinkPrefix = localStoragePrefix + 'github_link_';
// the last project file built for a GitHub push and its exportedAt (suffix: `<projectId>`); see githubStorage.ts
export const localStorageGitHubPushedExportPrefix = localStoragePrefix + 'github_pushed_export_';
// what the assistant changed, marked on the canvas (suffix: `<projectId>`); see agentChangeMarks.ts
export const localStorageAgentChangesPrefix = localStoragePrefix + 'agent_changes_';
// the project's test app on the app host (suffix: `<projectId>`); see testAppStorage.ts
export const localStorageTestAppPrefix = localStoragePrefix + 'test_app_';
// the width of the test-app panel the user chose, for this tab; see testAppStorage.ts
export const sessionStorageAppPreviewWidth = localStoragePrefix + 'app_preview_width';

// external service URLs
export const RENDER_DEPLOY_URL_BASE = 'https://render.com/deploy';

// feature flags
export const SHOW_FULL_AGENT_CONFIGURATION = false;
export const DEFAULT_AGENT_CONFIGURATION_NAME = 'Default Agent Configuration';
export const SHOW_AGENT_PERSONALIZATION_BUTTON = false;

// Project constants
export const localStorageProjectPrefix = localStoragePrefix + 'project_';
export const localStorageLatestProject = localStoragePrefix + 'latest_project';
export const localStorageProjectsList = localStoragePrefix + 'projects';
// Per-diagram User Model validation records (app/shell/userModelValidation.ts).
export const localStorageUserModelValidation = localStoragePrefix + 'user_model_validation';

// Unified LLM BYOK session-storage keys — ONE key for the whole app, read and
// written only through shared/services/llmKeyStorage.
// The user's Anthropic / OpenAI / Mistral / Nebius key is stored ONLY in sessionStorage
// (tab-lifetime, cleared on tab close), never in localStorage or Redux. A
// single shared key means the user enters it in ONE place (the shared BYOK
// dialog, reachable from the assistant drawer, the assistant popup, and the
// Settings page) and it applies to BOTH the assistant/modeling-agent AND the
// Spec-Driven Agent.
export const sessionStorageLlmApiKey = localStoragePrefix + 'llm_api_key';
export const sessionStorageLlmProvider = localStoragePrefix + 'llm_provider';
export const sessionStorageLlmModel = localStoragePrefix + 'llm_model';
// OpenAI-compatible base URL for the 'local' provider (user-supplied, e.g.
// http://localhost:11434/v1 for Ollama). Empty/missing = use the backend's own
// default (its OPENAI_BASE_URL env, or the SDK default). A gateway provider
// ('pia') has none: the server resolves it from its model catalog.
export const sessionStorageLlmBaseUrl = localStoragePrefix + 'llm_base_url';

// User-chosen run budget (NOT secret — still session-scoped so it sits
// next to the key/model it applies to). Values are plain numbers
// serialised as strings: USD for cost, whole seconds for runtime.
export const sessionStorageSpecDrivenMaxCostUsd = localStoragePrefix + 'smart_gen_max_cost_usd';
export const sessionStorageSpecDrivenMaxRuntimeSeconds =
  localStoragePrefix + 'smart_gen_max_runtime_seconds';
// Keyless "Free" tier opt-in for the Spec-Driven Agent. The free tier uses a server-hosted
// open-weight model and needs NO API key, so it must NOT be represented by
// writing a placeholder into the unified LLM key above — that store is SHARED
// with the assistant, and a fake key would break the assistant's own calls.
// This dedicated flag records the opt-in independently. Value: '1' when set.
export const sessionStorageSpecDrivenFreeTier = localStoragePrefix + 'smart_gen_free_tier';
// Explicitly chosen free-tier model id. Stored ONLY when the user picked the
// server's non-default (fallback/self-hosted) free model; absent = the server's
// default. Kept apart from the unified LLM model key above for the same reason
// as the free flag — that store is shared with the assistant's BYOK settings.
export const sessionStorageSpecDrivenFreeModel = localStoragePrefix + 'smart_gen_free_model';

// Opt-in research telemetry label, set on app load from a `?pilot=<label>`
// URL and scoped to the tab. Every telemetry event this tab produces carries
// it; sessions without it produce no telemetry. Value matches
// ^[A-Za-z0-9_-]{1,16}$ — never a name or email.
export const sessionStoragePilotParticipant = localStoragePrefix + 'pilot_participant';

// "Describe your app" hand-off key.
// The Project Hub's Describe flow stashes the user's plain-language prompt here,
// then closes and hands off to the assistant. The assistant consumes-and-clears
// it exactly once — after it has mounted AND its WebSocket is connected — and
// auto-submits it so the agent starts building immediately. Session-scoped so it
// never survives a tab close; the one-shot consume guards against replaying a
// stale prompt.
export const sessionStoragePendingAssistantPrompt = localStoragePrefix + 'pending_assistant_prompt';

// Set when an "agentic" project is created (or when the app is opened with
// ?agentic): WorkspaceShell consumes-and-clears it once a project is loaded to
// open the assistant drawer automatically (no prompt is auto-sent).
export const sessionStorageOpenAssistantOnLoad = localStoragePrefix + 'open_assistant_on_load';

// Remembers whether the assistant drawer was left open or closed, scoped to the
// tab (sessionStorage) so it survives an in-tab reload but not a tab close.
// WorkspaceShell (which owns the drawer's open state) reads this on mount and
// writes it whenever the user opens/closes the drawer, so the assistant stays
// where the user left it during a session. Value: '1' when open, '0' when closed.
export const sessionStorageAssistantDrawerOpen = localStoragePrefix + 'assistant_drawer_open';

// One-shot flag: set once the assistant handle has played its subtle "you can
// drag me" hint animation this tab, so it plays at most once per session and
// never replays on a re-render or navigation. Value: '1' when already hinted.
export const sessionStorageAssistantHandleHinted = localStoragePrefix + 'assistant_handle_hinted';

// Where the user said the assistant's next change goes ("Changes go to: the
// app / the model"), for the project's last Spec-Driven run, scoped to the tab.
// Value: JSON `{ runId, target }`. Suffix: `<projectId>`.
export const sessionStorageAssistantChangeTargetPrefix = localStoragePrefix + 'assistant_change_target_';

// Spec-Driven Agent — per-project last successful run id (incremental modify).
// When a spec-driven run finishes, its run_id is stashed here keyed by
// project so a follow-up "add feature X" can send `mode:'modify'` +
// `base_run_id` and edit the existing app in place instead of rebuilding —
// as long as the run is still within the backend's download TTL. Stored in
// localStorage (not sessionStorage) so it survives a reload. Suffix: `<projectId>`.
export const localStorageSpecDrivenLastRunPrefix = localStoragePrefix + 'smartgen_lastrun_';
// The request (the user's own words) the project's latest run was started
// with, so a later request that says only "try again" still has the
// application's description. Content, never sent to analytics. Suffix: `<projectId>`.
export const localStorageSpecDrivenRunRequestPrefix = localStoragePrefix + 'smartgen_request_';
// Minimal pointer to a currently-running durable generation. Versioned so a
// future schema change never misreads old recovery data. Contains no API key,
// prompt, model payload, or generated content.
export const localStorageSpecDrivenActiveRunV1 = localStoragePrefix + 'smartgen_active:v1';
// V2 stores one pointer per run (`...:v2:<runId>`), preventing concurrent
// runs in different tabs/projects from overwriting a single global record.
export const localStorageSpecDrivenActiveRunV2Prefix =
  localStoragePrefix + 'smartgen_active:v2:';
// '1' when the user asked for a browser notification when a run finishes.
export const localStorageSpecDrivenNotifyOnFinish = localStoragePrefix + 'smartgen_notify_on_finish';

// Spec-Driven Agent "Push to GitHub" connect-first intent.
// When the user clicks "Push to GitHub" on a finished spec-driven run card but
// isn't signed in yet, we stash ``{ runId, projectId }`` here and kick off the
// GitHub OAuth redirect. After the redirect back, the push hook consumes this
// (once, for the matching project) and reopens the push dialog for that run.
export const sessionStorageSpecDrivenPushIntent = localStoragePrefix + 'smart_gen_push_intent';

// "Continue from GitHub" connect-first intent.
// When the user picks "Continue from GitHub" in the Project Hub but isn't signed
// in yet, we stash this flag and kick off the GitHub OAuth redirect. After the
// redirect back, the Project Hub bootstrap keeps the hub open and the hub jumps
// straight to the GitHub repo picker (consuming-and-clearing this flag once).
export const sessionStorageContinueFromGithubIntent = localStoragePrefix + 'continue_from_github_intent';

// `?buml=` import connect-first intent.
// When a `?buml=` link points to a file only the user's GitHub sign-in can
// read and this tab has none, we stash the link here and kick off the GitHub
// OAuth redirect. After the redirect back, the project bootstrap consumes it
// (clearing it first, so the import cannot loop) and imports the file.
export const sessionStorageBumlImportIntent = localStoragePrefix + 'buml_import_intent';

// Every other Web Storage key. Read and written only through the modules in
// shared/services/storage/ (ESLint forbids storage access anywhere else). Some
// predate the `besser_` prefix; the spellings are kept so users keep their data.
export const localStorageStorageVersion = localStoragePrefix + 'storage_version';
export const localStorageLanguage = localStoragePrefix + 'language'; // written by the i18next detector
export const localStorageAnalyticsConsent = localStoragePrefix + 'analytics_consent';
// BAF keys the assistant's backend session on this per-browser id.
export const localStorageAssistantUserId = localStoragePrefix + 'assistant_user_id';
export const localStorageAssistantRateLimiterState = 'umlAgentRateLimiterState';
export const localStorageAssistantRateLimiterProbe = '__umlAgentRateLimiter__';
export const localStorageGitHubUsername = 'github_username';
// GitHub sign-in, shared by the browser's tabs; until 8.11 it was tab-scoped (sessionStorage 'github_session').
export const localStorageGitHubSession = localStoragePrefix + 'github_session';
export const localStorageGitHubSessionTimestamp = localStoragePrefix + 'github_session_timestamp';
export const localStorageGitHubSessionExpired = localStoragePrefix + 'github_session_expired';
export const localStorageSpecDrivenRunSeedModels = localStoragePrefix + 'smartgen_run_seed_models';
export const localStorageSpecDrivenRunModelOutcomes = localStoragePrefix + 'smartgen_run_model_outcomes';
// Pre-unified GitHub metadata; read for migration and removed with the project.
export const localStorageLegacyGitHubLinkedRepos = localStoragePrefix + 'github_linked_repos';
export const localStorageLegacyGitHubAutoCommit = localStoragePrefix + 'github_auto_commit';
// Pre-projects agent config; migrated once into per-project storage.
export const localStorageLegacyAgentConfig = 'agentConfig';
// Project traces before IndexedDB, one per project id; moved over when first read, removed with the project.
export const localStorageLegacyTracePrefix = localStoragePrefix + 'traces_';
// What the crash screen's reset removed, kept outside `besser_` so the reset itself does not clear it.
export const localStorageResetRecoveryCopy = 'besser-reset-recovery-copy';
// Unprefixed keys of the pre-v7 webapp, removed by the v2 storage migration and by "Reset and reload".
// Literals on purpose: the keys of a past version must not follow a rename of a live constant.
// 'github_username' and 'umlAgentRateLimiterState' are still live: clearing them is intended (Reset
// wipes all app state, and both are rebuilt on use; the server enforces its own rate limit).
export const legacyUnprefixedLocalStorageKeys: readonly string[] = [
  'latestDiagram',
  'agentConfig',
  'agentPersonalization',
  'github_session',
  'github_username',
  'last_published_token',
  'last_published_type',
  'umlAgentRateLimiterState',
];

// Per-tab conversation copy used before v8.9.3; read once to move it to the project's key below.
export const sessionStorageAssistantConversation = localStoragePrefix + 'assistant_conversation_v1';
// The assistant conversation of one project, `<prefix><projectId>`, shared by every tab.
export const localStorageAssistantConversationPrefix = localStoragePrefix + 'assistant_conversation_v2_';
// Per-tab assistant session id, shared by the WebSocket payloads and telemetry.
export const sessionStorageAssistantSessionId = 'besser-assistant-session-id';
// Per-tab `?demo=` token; never localStorage, a demo must not outlive the tab.
export const sessionStorageDemoToken = 'besser-demo-token';
// Set when a stale lazy chunk forced one reload this tab (no reload loop).
export const sessionStorageChunkReloaded = localStoragePrefix + 'chunkReloaded';
// The tab's run principal (`X-BESSER-Principal`): it owns the Spec-Driven runs the tab starts or imports.
export const sessionStorageRunPrincipal = localStoragePrefix + 'run_principal';

// Semantic check backend endpoints (derived from BACKEND_URL), streamed as SSE.
export const SEMANTIC_CHECK_ENDPOINT = `${BACKEND_URL}/semantic-consistency-check`;
export const GENERATE_OBJECT_DIAGRAM_ENDPOINT = `${BACKEND_URL}/generate-object-diagram`;

// Spec-Driven Agent backend endpoints (derived from BACKEND_URL).
export const SMART_GEN_ENDPOINT = `${BACKEND_URL}/spec-driven/generate`;
export const cancelSpecDrivenUrl = (runId: string): string =>
  `${BACKEND_URL}/spec-driven/cancel/${runId}`;
export const finishSpecDrivenUrl = (runId: string): string =>
  `${BACKEND_URL}/spec-driven/finish/${runId}`;
export const resumeSpecDrivenUrl = (runId: string): string =>
  `${BACKEND_URL}/spec-driven/resume/${encodeURIComponent(runId)}`;
export const specDrivenRunStatusUrl = (runId: string): string =>
  `${BACKEND_URL}/spec-driven/runs/${encodeURIComponent(runId)}`;
export const specDrivenRunEventsUrl = (runId: string, afterSequence = 0): string =>
  `${specDrivenRunStatusUrl(runId)}/events?after=${Math.max(0, Math.trunc(afterSequence))}`;

/**
 * Polling counterpart of `specDrivenRunEventsUrl`: the same durable event log
 * read as a short, terminating JSON response instead of a stream, sharing one
 * sequence cursor. A TLS-inspecting corporate proxy buffers a response body
 * before releasing it and an SSE body never ends, so the stream is the one thing
 * in the app such a proxy breaks; short JSON requests traverse it normally.
 */
export const specDrivenRunEventsJsonUrl = (
  runId: string,
  afterSequence = 0,
  limit = 250,
): string =>
  `${specDrivenRunStatusUrl(runId)}/events.json` +
  `?after=${Math.max(0, Math.trunc(afterSequence))}&limit=${Math.trunc(limit)}`;

// BESSER Lab run stream (SSE); the lab's JSON routes are called through apiClient in shared/api/lab.ts.
export const LAB_MESSAGE_ENDPOINT = `${BACKEND_URL}/lab/message`;

// date formats
export const longDate = 'MMMM Do YYYY, h:mm:ss a';

// toast hide duration in ms
export const toastAutohideDelay = 2000;

// bug report repository ("owner/repo") — the single place to retarget issue reporting
export const bugReportRepo = 'BESSER-PEARL/BESSER';
export const bugReportURL = `https://github.com/${bugReportRepo}/issues/new?template=bug-report.md`;

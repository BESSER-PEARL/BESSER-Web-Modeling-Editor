/**
 * Hosted service URLs. They match the production deployment of https://editor.besser-pearl.org
 * (BESSER's `.github/workflows/deploy-wme.yml` builds the editor with these).
 */
export const HOSTED_EDITOR_ORIGIN = 'https://editor.besser-pearl.org';
export const HOSTED_BACKEND_URL = `${HOSTED_EDITOR_ORIGIN}/besser_api`;
export const HOSTED_AGENT_WS_URL = 'wss://editor.besser-pearl.org/agent';

export const DOCS_URL = 'https://besser.readthedocs.io/en/latest/';
export const EDITOR_DOCS_URL = 'https://besser.readthedocs.io/projects/besser-web-modeling-editor/en/latest/';
export const REPO_URL = 'https://github.com/BESSER-PEARL/BESSER-Web-Modeling-Editor';
export const ISSUES_URL = `${REPO_URL}/issues/new`;
export const BESSER_REPO_URL = 'https://github.com/BESSER-PEARL/BESSER';

/** The Python module the local backend is started from (BESSER's `besser-wme-backend` entry point). */
export const BACKEND_CLI_MODULE = 'besser.utilities.web_modeling_editor.backend.cli';
/** Path under the backend that answers `{"status": "ok"}`. Note: not under `/besser_api`. */
export const BACKEND_HEALTH_PATH = '/health';
/** The API prefix every editor call uses. */
export const BACKEND_API_PREFIX = '/besser_api';

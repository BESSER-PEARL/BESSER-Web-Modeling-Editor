/** Desktop settings: defaults, validation of what is on disk, and the JSON file store. */
import fs from 'node:fs';
import path from 'node:path';

import {
  APP_THEMES,
  ASSISTANT_ENGINES,
  LLM_KEY_PROVIDERS,
  type AppTheme,
  type AssistantEngine,
  type AssistantMode,
  type BackendMode,
  type DesktopSettings,
  type LlmKeyProvider,
  type ProjectFileRecord,
} from '../shared/contract';
import { normalizeWsUrl } from '../backend/urls';
import { isDesktopLanguage } from '../i18n/desktopI18n';

export const MAX_RECENT_FILES = 10;
export const MAX_PROJECT_FILES = 50;

export const DEFAULT_SETTINGS: DesktopSettings = Object.freeze({
  backendMode: 'auto',
  pythonPath: '',
  besserCheckoutPath: '',
  agentWsUrl: '',
  assistantMode: 'auto',
  llmProvider: 'openai',
  assistantEngine: 'api-key',
  claudeCodeModel: '',
  codexModel: '',
  claudeConfigDir: '',
  codexHome: '',
  language: '',
  theme: 'system',
  recentFiles: [],
  projectFiles: {},
  checkForUpdatesOnStart: true,
}) as DesktopSettings;

const BACKEND_MODES: readonly BackendMode[] = ['auto', 'bundled', 'local', 'hosted'];
const ASSISTANT_MODES: readonly AssistantMode[] = ['auto', 'hosted'];

const str = (value: unknown): string => (typeof value === 'string' ? value.trim() : '');

/**
 * Turn anything (a hand-edited or older settings file, or a patch from the Settings window)
 * into valid settings. Unknown keys are dropped, wrong types fall back to the default.
 */
export function normalizeSettings(raw: unknown, base: DesktopSettings = DEFAULT_SETTINGS): DesktopSettings {
  const input = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const has = (key: keyof DesktopSettings) => Object.prototype.hasOwnProperty.call(input, key);

  const backendMode =
    has('backendMode') && BACKEND_MODES.includes(input.backendMode as BackendMode)
      ? (input.backendMode as BackendMode)
      : base.backendMode;
  const agentWsRaw = has('agentWsUrl') ? str(input.agentWsUrl) : base.agentWsUrl;
  // An invalid agent URL is dropped (empty = hosted default) rather than saved and silently ignored.
  const agentWsUrl = agentWsRaw === '' ? '' : (normalizeWsUrl(agentWsRaw) ?? base.agentWsUrl);
  const recentFiles =
    has('recentFiles') && Array.isArray(input.recentFiles)
      ? dedupe(input.recentFiles.filter((f): f is string => typeof f === 'string' && f.trim() !== '')).slice(
          0,
          MAX_RECENT_FILES,
        )
      : base.recentFiles;

  return {
    backendMode,
    pythonPath: has('pythonPath') ? str(input.pythonPath) : base.pythonPath,
    besserCheckoutPath: has('besserCheckoutPath') ? str(input.besserCheckoutPath) : base.besserCheckoutPath,
    agentWsUrl,
    assistantMode:
      has('assistantMode') && ASSISTANT_MODES.includes(input.assistantMode as AssistantMode)
        ? (input.assistantMode as AssistantMode)
        : base.assistantMode,
    llmProvider:
      has('llmProvider') && (LLM_KEY_PROVIDERS as readonly string[]).includes(input.llmProvider as string)
        ? (input.llmProvider as LlmKeyProvider)
        : base.llmProvider,
    assistantEngine:
      has('assistantEngine') && (ASSISTANT_ENGINES as readonly string[]).includes(input.assistantEngine as string)
        ? (input.assistantEngine as AssistantEngine)
        : base.assistantEngine,
    // A model name is the user's own text for their CLI's --model; no spaces, a sane length.
    claudeCodeModel: has('claudeCodeModel') ? modelName(input.claudeCodeModel, base.claudeCodeModel) : base.claudeCodeModel,
    codexModel: has('codexModel') ? modelName(input.codexModel, base.codexModel) : base.codexModel,
    claudeConfigDir: has('claudeConfigDir') ? configDir(input.claudeConfigDir, base.claudeConfigDir) : base.claudeConfigDir,
    codexHome: has('codexHome') ? configDir(input.codexHome, base.codexHome) : base.codexHome,
    language: has('language') && isDesktopLanguage(input.language) ? input.language : has('language') ? '' : base.language,
    theme: has('theme') && isAppTheme(input.theme) ? input.theme : base.theme,
    recentFiles,
    projectFiles: has('projectFiles') ? normalizeProjectFiles(input.projectFiles) : { ...base.projectFiles },
    checkForUpdatesOnStart:
      has('checkForUpdatesOnStart') && typeof input.checkForUpdatesOnStart === 'boolean'
        ? input.checkForUpdatesOnStart
        : base.checkForUpdatesOnStart,
  };
}

export const isAppTheme = (value: unknown): value is AppTheme =>
  typeof value === 'string' && (APP_THEMES as readonly string[]).includes(value);

const PROJECT_ID_RE = /^[\w.:-]{1,200}$/;
const FINGERPRINT_RE = /^[0-9a-f]{8,128}$/;
const FILE_HASH_RE = /^[0-9a-f]{64}$/;

/** Valid entries only (id → absolute path + optional fingerprint and file hash), at most MAX_PROJECT_FILES. */
export function normalizeProjectFiles(raw: unknown): Record<string, ProjectFileRecord> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const out: Record<string, ProjectFileRecord> = {};
  for (const [id, value] of Object.entries(raw as Record<string, unknown>)) {
    if (Object.keys(out).length >= MAX_PROJECT_FILES) break;
    if (!PROJECT_ID_RE.test(id) || !value || typeof value !== 'object') continue;
    const record = value as Record<string, unknown>;
    const filePath = str(record.path);
    if (!filePath || !path.isAbsolute(filePath)) continue;
    const fingerprint = typeof record.savedFingerprint === 'string' && FINGERPRINT_RE.test(record.savedFingerprint)
      ? record.savedFingerprint
      : undefined;
    const fileHash = typeof record.fileHash === 'string' && FILE_HASH_RE.test(record.fileHash) ? record.fileHash : undefined;
    out[id] = {
      path: filePath,
      ...(fingerprint ? { savedFingerprint: fingerprint } : {}),
      ...(fileHash ? { fileHash } : {}),
    };
  }
  return out;
}

export function setProjectFile(
  files: Record<string, ProjectFileRecord>,
  projectId: string,
  record: ProjectFileRecord,
): Record<string, ProjectFileRecord> {
  // One project per file: another project linked to the same path loses the link, so two
  // projects never save over each other.
  const rest = Object.entries(files).filter(([id, other]) => id !== projectId && other.path !== record.path);
  return normalizeProjectFiles(Object.fromEntries([[projectId, record], ...rest]));
}

/** The project linked to `filePath`, if any (the most recent one). */
export function projectForFile(
  files: Record<string, ProjectFileRecord>,
  filePath: string,
): { projectId: string; record: ProjectFileRecord } | null {
  const found = Object.entries(files).find(([, record]) => record.path === filePath);
  return found ? { projectId: found[0], record: found[1] } : null;
}

/** An absolute directory path (no NUL, sane length), or empty; anything else keeps the old value. */
function configDir(value: unknown, fallback: string): string {
  const text = str(value);
  if (text === '') return '';
  return text.length <= 1024 && !text.includes('\0') && (path.isAbsolute(text) || path.win32.isAbsolute(text))
    ? text
    : fallback;
}

function modelName(value: unknown, fallback: string): string {
  const text = str(value);
  if (text === '') return '';
  return /^[\w.:/@[\]-]{1,100}$/.test(text) ? text : fallback;
}

function dedupe(values: string[]): string[] {
  return [...new Set(values)];
}

/** Put `file` first in the recent list. */
export function addRecentFile(recent: string[], file: string, max = MAX_RECENT_FILES): string[] {
  return [file, ...recent.filter((f) => f !== file)].slice(0, max);
}

/** True when a change to these keys needs the backend restarted (and the window reloaded). */
export function needsBackendRestart(before: DesktopSettings, after: DesktopSettings): boolean {
  return (
    before.backendMode !== after.backendMode ||
    before.pythonPath !== after.pythonPath ||
    before.besserCheckoutPath !== after.besserCheckoutPath ||
    before.agentWsUrl !== after.agentWsUrl ||
    before.assistantMode !== after.assistantMode ||
    before.assistantEngine !== after.assistantEngine ||
    before.claudeCodeModel !== after.claudeCodeModel ||
    before.codexModel !== after.codexModel ||
    before.claudeConfigDir !== after.claudeConfigDir ||
    before.codexHome !== after.codexHome
  );
}

/** Settings persisted as JSON in `userData/settings.json`. */
export class SettingsStore {
  private current: DesktopSettings;

  constructor(readonly file: string) {
    this.current = this.read();
  }

  get(): DesktopSettings {
    return { ...this.current, recentFiles: [...this.current.recentFiles], projectFiles: { ...this.current.projectFiles } };
  }

  update(patch: Partial<DesktopSettings>): DesktopSettings {
    this.current = normalizeSettings({ ...this.current, ...patch });
    this.write();
    return this.get();
  }

  private read(): DesktopSettings {
    try {
      return normalizeSettings(JSON.parse(fs.readFileSync(this.file, 'utf8')));
    } catch {
      return normalizeSettings({});
    }
  }

  private write(): void {
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    const tmp = `${this.file}.tmp`;
    fs.writeFileSync(tmp, `${JSON.stringify(this.current, null, 2)}\n`, 'utf8');
    fs.renameSync(tmp, this.file);
  }
}

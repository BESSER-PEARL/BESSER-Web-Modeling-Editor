/** Desktop settings: defaults, validation of what is on disk, and the JSON file store. */
import fs from 'node:fs';
import path from 'node:path';

import { LLM_KEY_PROVIDERS, type AssistantMode, type BackendMode, type DesktopSettings, type LlmKeyProvider } from '../shared/contract';
import { normalizeWsUrl } from '../backend/urls';

export const MAX_RECENT_FILES = 10;

export const DEFAULT_SETTINGS: DesktopSettings = Object.freeze({
  backendMode: 'auto',
  pythonPath: '',
  besserCheckoutPath: '',
  agentWsUrl: '',
  assistantMode: 'auto',
  llmProvider: 'openai',
  recentFiles: [],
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
    recentFiles,
    checkForUpdatesOnStart:
      has('checkForUpdatesOnStart') && typeof input.checkForUpdatesOnStart === 'boolean'
        ? input.checkForUpdatesOnStart
        : base.checkForUpdatesOnStart,
  };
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
    before.assistantMode !== after.assistantMode
  );
}

/** Settings persisted as JSON in `userData/settings.json`. */
export class SettingsStore {
  private current: DesktopSettings;

  constructor(readonly file: string) {
    this.current = this.read();
  }

  get(): DesktopSettings {
    return { ...this.current, recentFiles: [...this.current.recentFiles] };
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

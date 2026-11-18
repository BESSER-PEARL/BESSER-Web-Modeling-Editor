import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

import {
  addRecentFile,
  DEFAULT_SETTINGS,
  needsBackendRestart,
  normalizeSettings,
  SettingsStore,
} from '../src/settings/settings';

describe('normalizeSettings', () => {
  it('returns defaults for garbage', () => {
    expect(normalizeSettings(null)).toEqual(DEFAULT_SETTINGS);
    expect(normalizeSettings('x')).toEqual(DEFAULT_SETTINGS);
  });

  it('keeps valid values, drops invalid ones and unknown keys', () => {
    const s = normalizeSettings({
      backendMode: 'local',
      pythonPath: ' /usr/bin/python3 ',
      agentWsUrl: 'http://not-a-ws-url',
      recentFiles: ['/a.besser', 3, '/a.besser', '/b.besser'],
      checkForUpdatesOnStart: 'yes',
      evil: true,
    });
    expect(s).toEqual({
      ...DEFAULT_SETTINGS,
      backendMode: 'local',
      pythonPath: '/usr/bin/python3',
      recentFiles: ['/a.besser', '/b.besser'],
    });
    expect(normalizeSettings({ backendMode: 'cloud' }).backendMode).toBe('auto');
  });

  it('theme: the system scheme until the editor says light or dark', () => {
    expect(DEFAULT_SETTINGS.theme).toBe('system');
    expect(normalizeSettings({ theme: 'dark' }).theme).toBe('dark');
    expect(normalizeSettings({ theme: 'light' }).theme).toBe('light');
    expect(normalizeSettings({ theme: 'sepia' }).theme).toBe('system');
    expect(normalizeSettings({ language: 'fr' }, { ...DEFAULT_SETTINGS, theme: 'dark' }).theme).toBe('dark');
  });

  it('accepts a valid agent URL and empty to reset', () => {
    expect(normalizeSettings({ agentWsUrl: 'ws://localhost:8765' }).agentWsUrl).toBe('ws://localhost:8765');
    expect(normalizeSettings({ agentWsUrl: '' }, { ...DEFAULT_SETTINGS, agentWsUrl: 'ws://x' }).agentWsUrl).toBe('');
  });
});

describe('recent files and restarts', () => {
  it('moves a file to the front and caps the list', () => {
    const list = Array.from({ length: 10 }, (_, i) => `/f${i}.besser`);
    const next = addRecentFile(list, '/f5.besser');
    expect(next[0]).toBe('/f5.besser');
    expect(next).toHaveLength(10);
    expect(addRecentFile(list, '/new.besser')).toHaveLength(10);
  });

  it('only backend-related changes need a restart', () => {
    expect(needsBackendRestart(DEFAULT_SETTINGS, { ...DEFAULT_SETTINGS, recentFiles: ['/x'] })).toBe(false);
    expect(needsBackendRestart(DEFAULT_SETTINGS, { ...DEFAULT_SETTINGS, backendMode: 'hosted' })).toBe(true);
    expect(needsBackendRestart(DEFAULT_SETTINGS, { ...DEFAULT_SETTINGS, pythonPath: '/p' })).toBe(true);
    expect(needsBackendRestart(DEFAULT_SETTINGS, { ...DEFAULT_SETTINGS, assistantEngine: 'codex' })).toBe(true);
    expect(needsBackendRestart(DEFAULT_SETTINGS, { ...DEFAULT_SETTINGS, claudeCodeModel: 'm' })).toBe(true);
  });

  it('assistant engine: the API key by default, known engines only, model names as plain words', () => {
    expect(DEFAULT_SETTINGS).toMatchObject({ assistantEngine: 'api-key', claudeCodeModel: '', codexModel: '' });
    expect(normalizeSettings({ assistantEngine: 'claude-code' }).assistantEngine).toBe('claude-code');
    expect(normalizeSettings({ assistantEngine: 'gemini' }).assistantEngine).toBe('api-key');
    expect(normalizeSettings({ claudeCodeModel: ' my-model[1m] ' }).claudeCodeModel).toBe('my-model[1m]');
    expect(normalizeSettings({ codexModel: '--dangerous flag' }).codexModel).toBe('');
    expect(normalizeSettings({ codexModel: 'x'.repeat(101) }).codexModel).toBe('');
  });
});

describe('SettingsStore', () => {
  it('persists JSON and survives a corrupt file', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'besser-settings-'));
    const file = path.join(dir, 'settings.json');
    fs.writeFileSync(file, '{not json');
    const store = new SettingsStore(file);
    expect(store.get()).toEqual(DEFAULT_SETTINGS);
    store.update({ backendMode: 'hosted' });
    expect(JSON.parse(fs.readFileSync(file, 'utf8')).backendMode).toBe('hosted');
    expect(new SettingsStore(file).get().backendMode).toBe('hosted');
    fs.rmSync(dir, { recursive: true });
  });
});

/**
 * The two fields the editor sends the modeling agent with every message:
 * what the next run would use (by the run start's own rule, never the key)
 * and the project's last run with its request and whether it expired.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { readGenerationContext, readGenerationKey, readRunTier } from '../generationKey';
import { readLastGeneration } from '../lastGeneration';
import {
  FALLBACK_SMART_GEN_CONFIG,
  getSpecDrivenConfig,
  peekServerSpecDrivenConfig,
  type SpecDrivenConfig,
} from '../../../shared/services/specDrivenConfig';
import {
  writeFreeTierModel,
  writeFreeTierSelected,
  writeLlmKey,
  writeLocalEngineSelected,
} from '../../../shared/services/llmKeyStorage';
import { recordProjectRunRequest, writeProjectLastRun } from '../../../shared/services/storage/specDrivenRunRecords';
import { getDemoToken } from '../../../shared/services/demoMode';

vi.mock('../../../shared/services/specDrivenConfig', async (importOriginal) => {
  const mod = await importOriginal<typeof import('../../../shared/services/specDrivenConfig')>();
  return { ...mod, peekServerSpecDrivenConfig: vi.fn(), getSpecDrivenConfig: vi.fn(() => new Promise(() => {})) };
});

vi.mock('../../../shared/services/demoMode', () => ({ getDemoToken: vi.fn(() => null) }));

const config = (overrides: Partial<SpecDrivenConfig> = {}): SpecDrivenConfig => ({
  ...FALLBACK_SMART_GEN_CONFIG,
  download_ttl_seconds: 3600,
  free_tier: { ...FALLBACK_SMART_GEN_CONFIG.free_tier, available: true },
  ...overrides,
});

const RUN = 'b'.repeat(32);

/** Instructions as the assistant frames the user's request. */
const framedRequest = (request: string) =>
  "## Assistant's notes (may be inaccurate)\n\nNotes.\n\n## The user's original request, verbatim\n\n" + request;

beforeEach(() => {
  window.sessionStorage.clear();
  window.localStorage.clear();
  vi.mocked(getDemoToken).mockReturnValue(null);
  vi.mocked(peekServerSpecDrivenConfig).mockReturnValue(config());
});

describe('readGenerationKey', () => {
  it('names the stored key by provider and model, never the key', () => {
    writeLlmKey('anthropic', 'sk-ant-secret', 'claude-test-model');
    const key = readGenerationKey();
    expect(key).toEqual({ tier: 'own', provider: 'anthropic', model: 'claude-test-model' });
    expect(JSON.stringify(key)).not.toContain('sk-ant-secret');
  });

  it('sends a null model for the provider default', () => {
    writeLlmKey('openai', 'sk-secret');
    expect(readGenerationKey()).toEqual({ tier: 'own', provider: 'openai', model: null });
  });

  it('prefers the selected free tier over a stored key, as the run does', () => {
    writeLlmKey('openai', 'sk-secret');
    writeFreeTierSelected(true);
    writeFreeTierModel('free-model-b');
    expect(readGenerationKey()).toEqual({ tier: 'free', provider: 'free', model: 'free-model-b' });
  });

  it('is the free tier a first run defaults to when the server offers it', () => {
    expect(readGenerationKey()).toEqual({ tier: 'free', provider: 'free', model: null });
  });

  it('is none when there is no key and no free tier', () => {
    vi.mocked(peekServerSpecDrivenConfig).mockReturnValue(config({ free_tier: FALLBACK_SMART_GEN_CONFIG.free_tier }));
    expect(readGenerationKey()).toEqual({ tier: 'none' });
  });

  it('counts a demo link as the keyless tier', () => {
    vi.mocked(getDemoToken).mockReturnValue('demo-token');
    writeLlmKey('openai', 'sk-secret');
    expect(readGenerationKey()).toEqual({ tier: 'free', provider: 'sponsored', model: null });
  });
});

describe('readGenerationKey with the local engine (desktop app, installed Claude Code)', () => {
  const LABEL = 'Claude Code (your installed CLI)';
  const withLocalEngine = (overrides: Partial<SpecDrivenConfig> = {}) =>
    vi
      .mocked(peekServerSpecDrivenConfig)
      .mockReturnValue(
        config({ local_engine: { available: true, provider: 'claude-code', label: LABEL }, ...overrides }),
      );

  it('is the local tier without a key, never "none"', () => {
    withLocalEngine({ free_tier: FALLBACK_SMART_GEN_CONFIG.free_tier });
    expect(readGenerationKey()).toEqual({ tier: 'local', provider: 'claude-code', label: LABEL });
    expect(readRunTier(false)).toEqual({ tier: 'local', engine: { provider: 'claude-code', label: LABEL } });
  });

  it('comes before the free tier the server offers (no opt-in yet)', () => {
    withLocalEngine();
    expect(readGenerationKey()?.tier).toBe('local');
  });

  it("leaves the user's own key in charge", () => {
    withLocalEngine();
    writeLlmKey('anthropic', 'sk-ant-secret', 'claude-test-model');
    expect(readGenerationKey()).toEqual({ tier: 'own', provider: 'anthropic', model: 'claude-test-model' });
  });

  it('leaves an explicit free-tier pick in charge', () => {
    withLocalEngine();
    writeFreeTierSelected(true);
    expect(readGenerationKey()?.tier).toBe('free');
  });

  it('wins over a stored key once picked in the key dialog; a later key save takes over again', () => {
    withLocalEngine();
    writeLlmKey('openai', 'sk-secret');
    writeLocalEngineSelected(true);
    expect(readGenerationKey()?.tier).toBe('local');
    writeLlmKey('openai', 'sk-secret');
    expect(readGenerationKey()?.tier).toBe('own');
  });

  it('ignores a pick the server no longer offers (the run would be refused)', () => {
    writeLlmKey('openai', 'sk-secret');
    writeLocalEngineSelected(true);
    expect(readGenerationKey()).toEqual({ tier: 'own', provider: 'openai', model: null });
  });
});

describe('readLastGeneration', () => {
  it('is absent without a recorded run', () => {
    expect(readLastGeneration('p1')).toBeUndefined();
    expect(readLastGeneration(undefined)).toBeUndefined();
  });

  it('carries the request and is not expired within the download lifetime', () => {
    writeProjectLastRun('p1', RUN, 1_000_000);
    recordProjectRunRequest('p1', framedRequest('Build a task board.'));
    expect(readLastGeneration('p1', 1_000_000 + 3_599_000)).toEqual({
      runId: RUN,
      at: 1_000_000,
      expired: false,
      request: 'Build a task board.',
    });
  });

  it('is expired once the configured lifetime has passed', () => {
    writeProjectLastRun('p1', RUN, 1_000_000);
    expect(readLastGeneration('p1', 1_000_000 + 3_600_000)).toEqual({ runId: RUN, at: 1_000_000, expired: true });
  });

  it('is not expired past the workspace lifetime while the server keeps the download it edits from', () => {
    vi.mocked(peekServerSpecDrivenConfig).mockReturnValue(
      config({ download_ttl_seconds: 3 * 3600, archive_ttl_seconds: 24 * 3600 }),
    );
    writeProjectLastRun('p1', RUN, 1_000_000);
    expect(readLastGeneration('p1', 1_000_000 + 4 * 3_600_000)?.expired).toBe(false);
    expect(readLastGeneration('p1', 1_000_000 + 24 * 3_600_000)?.expired).toBe(true);
  });

  it('still carries the request when no run of the project finished', () => {
    recordProjectRunRequest('p1', framedRequest('Build a task board.'));
    expect(readLastGeneration('p1')).toEqual({ request: 'Build a task board.' });
  });
});

describe('while the server config is unknown', () => {
  beforeEach(() => {
    vi.mocked(peekServerSpecDrivenConfig).mockReturnValue(null);
    vi.mocked(getSpecDrivenConfig).mockClear();
  });

  it('sends no generation key that only the config could decide', () => {
    expect(readGenerationKey()).toBeUndefined();
  });

  it('still sends a stored key or a chosen free tier, which need no config', () => {
    writeLlmKey('openai', 'sk-secret');
    expect(readGenerationKey()).toEqual({ tier: 'own', provider: 'openai', model: null });
    writeFreeTierSelected(true);
    expect(readGenerationKey()).toEqual({ tier: 'free', provider: 'free', model: null });
  });

  it('leaves out whether the last run expired', () => {
    writeProjectLastRun('p1', RUN, 1_000_000);
    recordProjectRunRequest('p1', framedRequest('Build a task board.'));
    expect(readLastGeneration('p1', 1_000_000 + 7_200_000)).toEqual({
      runId: RUN,
      at: 1_000_000,
      request: 'Build a task board.',
    });
  });

  it('asks for the config again with each message', () => {
    readGenerationContext('p1');
    readGenerationContext('p1');
    expect(getSpecDrivenConfig).toHaveBeenCalledTimes(2);
  });
});

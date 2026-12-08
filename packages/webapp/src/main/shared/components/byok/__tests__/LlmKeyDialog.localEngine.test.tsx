/**
 * The key dialog offers the server's local engine (the desktop app's installed
 * Claude Code CLI, `local_engine` in GET /spec-driven/config) next to the free
 * tier and the key providers, so the user sees what generation runs on and can
 * pick it over a stored key.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';

import { LlmKeyDialog } from '../LlmKeyDialog';
import {
  FALLBACK_SMART_GEN_CONFIG,
  getSpecDrivenConfig,
  peekSpecDrivenConfig,
  type SpecDrivenConfig,
} from '../../../services/specDrivenConfig';
import { readLocalEngineSelected } from '../../../services/llmKeyStorage';

vi.mock('../../../services/specDrivenConfig', async (importOriginal) => {
  const mod = await importOriginal<typeof import('../../../services/specDrivenConfig')>();
  return { ...mod, getSpecDrivenConfig: vi.fn(), peekSpecDrivenConfig: vi.fn() };
});

const LABEL = 'Claude Code (your installed CLI)';
const WITH_LOCAL_ENGINE: SpecDrivenConfig = {
  ...FALLBACK_SMART_GEN_CONFIG,
  local_engine: { available: true, provider: 'claude-code', label: LABEL },
};

const providerSelect = () => document.getElementById('llm-key-provider') as HTMLSelectElement;
const optionValues = () => Array.from(providerSelect().options).map((o) => o.value);

function useConfig(config: SpecDrivenConfig) {
  vi.mocked(getSpecDrivenConfig).mockResolvedValue(config);
  vi.mocked(peekSpecDrivenConfig).mockReturnValue(config);
}

beforeEach(() => {
  window.sessionStorage.clear();
  vi.clearAllMocks();
});

describe('LlmKeyDialog — the local engine', () => {
  it('is offered first, by its server label, and preselected when there is no key', async () => {
    useConfig(WITH_LOCAL_ENGINE);
    render(<LlmKeyDialog open onOpenChange={() => {}} />);
    await waitFor(() => expect(providerSelect().value).toBe('claude-code'));
    expect(optionValues()[0]).toBe('claude-code');
    expect(screen.getByRole('option', { name: LABEL })).toBeTruthy();
    // No key and no model to enter for it.
    expect(document.getElementById('llm-key-api-key')).toBeNull();
    expect(document.getElementById('llm-key-model')).toBeNull();
  });

  it('is not offered when the server does not run it', async () => {
    useConfig(FALLBACK_SMART_GEN_CONFIG);
    render(<LlmKeyDialog open onOpenChange={() => {}} />);
    await waitFor(() => expect(getSpecDrivenConfig).toHaveBeenCalled());
    expect(optionValues()).not.toContain('claude-code');
  });

  it("keeps a stored key's provider selected, with the engine one pick away", async () => {
    useConfig(WITH_LOCAL_ENGINE);
    window.sessionStorage.setItem('besser_llm_api_key', 'sk-ant-existing');
    window.sessionStorage.setItem('besser_llm_provider', 'anthropic');
    render(<LlmKeyDialog open onOpenChange={() => {}} />);
    await waitFor(() => expect(optionValues()).toContain('claude-code'));
    expect(providerSelect().value).toBe('anthropic');
  });

  it('saves the pick on its own flag, leaving the stored key for the assistant', async () => {
    useConfig(WITH_LOCAL_ENGINE);
    window.sessionStorage.setItem('besser_llm_api_key', 'sk-ant-existing');
    window.sessionStorage.setItem('besser_llm_provider', 'anthropic');
    window.sessionStorage.setItem('besser_smart_gen_free_tier', '1');
    const onSaved = vi.fn();
    const setUserApiKey = vi.fn();
    render(<LlmKeyDialog open onOpenChange={() => {}} onSaved={onSaved} client={{ setUserApiKey }} />);
    await waitFor(() => expect(optionValues()).toContain('claude-code'));
    fireEvent.change(providerSelect(), { target: { value: 'claude-code' } });
    fireEvent.click(screen.getByRole('button', { name: /^save$/i }));

    expect(readLocalEngineSelected()).toBe(true);
    expect(window.sessionStorage.getItem('besser_smart_gen_free_tier')).toBeNull();
    expect(window.sessionStorage.getItem('besser_llm_api_key')).toBe('sk-ant-existing');
    expect(setUserApiKey).not.toHaveBeenCalled();
    expect(onSaved).toHaveBeenCalledWith({ provider: 'claude-code', apiKey: '', model: '' });
  });

  it('is preselected again once picked, even with a stored key', async () => {
    useConfig(WITH_LOCAL_ENGINE);
    window.sessionStorage.setItem('besser_llm_api_key', 'sk-ant-existing');
    window.sessionStorage.setItem('besser_llm_provider', 'anthropic');
    window.sessionStorage.setItem('besser_smart_gen_local_engine', '1');
    render(<LlmKeyDialog open onOpenChange={() => {}} />);
    await waitFor(() => expect(providerSelect().value).toBe('claude-code'));
  });
});

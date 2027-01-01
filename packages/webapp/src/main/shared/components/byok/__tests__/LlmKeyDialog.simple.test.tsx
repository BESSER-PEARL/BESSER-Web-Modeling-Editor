/**
 * The optional second model for a run's simple tasks: hidden behind the "+",
 * sharing the first key on the same provider, and stored only in sessionStorage.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';

import { LlmKeyDialog } from '../LlmKeyDialog';
import { readLlmKey, readSimpleLlmKey, writeLlmKey, writeSimpleLlmKey } from '../../../services/llmKeyStorage';
import { FALLBACK_SMART_GEN_CONFIG, type SpecDrivenConfig } from '../../../services/specDrivenConfig';

const provider = (id: string, label: string, ...models: string[]) => ({
  id, label, hint: null, key_prefix: null, models: models.map((m, i) => ({ id: m, label: m, default: i === 0 })),
});
const CONFIG: SpecDrivenConfig = {
  ...FALLBACK_SMART_GEN_CONFIG,
  free_tier: { available: true, model: 'free-a', models: [{ id: 'free-a', default: true }] },
  providers: [
    provider('anthropic', 'Anthropic (Claude)', 'claude-big', 'claude-small'),
    provider('openai', 'OpenAI (GPT)', 'gpt-big', 'gpt-small'),
    provider('mistral', 'Mistral', 'mistral-small'),
    provider('local', 'Local (self-hosted)', 'qwen:7b'),
  ],
};
vi.mock('../../../services/specDrivenConfig', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../services/specDrivenConfig')>()),
  getSpecDrivenConfig: () => Promise.resolve(CONFIG),
  peekSpecDrivenConfig: () => CONFIG,
}));

const SIMPLE_KEY = 'besser_llm_simple';
const byId = (id: string) => document.getElementById(id) as HTMLInputElement;
const set = (id: string, value: string) => fireEvent.change(byId(id), { target: { value } });
const add = () => screen.queryByRole('button', { name: 'Second model for simple tasks' });
const save = () => fireEvent.click(screen.getByRole('button', { name: /^save$/i }));
const closed = vi.fn();
const open = (props: Partial<React.ComponentProps<typeof LlmKeyDialog>> = {}) => {
  cleanup();
  render(<LlmKeyDialog open onOpenChange={closed} {...props} />);
};

beforeEach(() => {
  window.sessionStorage.clear();
  window.localStorage.clear();
  closed.mockClear();
});

describe('LlmKeyDialog — a second model for simple tasks', () => {
  it('stays behind the "+": saving without it stores one model', () => {
    open();
    expect(byId('llm-simple-provider')).toBeNull();
    set('llm-key-api-key', 'sk-ant-first');
    save();
    expect(closed).toHaveBeenCalledWith(false);
    expect(window.sessionStorage.getItem(SIMPLE_KEY)).toBeNull();
  });

  it('on the same provider asks for no key and follows the first key', () => {
    open();
    set('llm-key-api-key', 'sk-ant-first');
    fireEvent.click(add()!);
    expect(byId('llm-simple-api-key')).toBeNull();
    expect(screen.getByText(/the model above does the complex work and this one the simple work/i)).toBeTruthy();
    set('llm-simple-model', 'claude-small');
    save();
    expect(readSimpleLlmKey()).toEqual({ provider: 'anthropic', apiKey: 'sk-ant-first', model: 'claude-small' });
    writeLlmKey('anthropic', 'sk-ant-replaced');
    expect(readSimpleLlmKey()?.apiKey).toBe('sk-ant-replaced');
  });

  it('refuses the same model twice', () => {
    open();
    set('llm-key-api-key', 'sk-ant-first');
    fireEvent.click(add()!);
    save();
    expect(screen.getByRole('alert').textContent).toMatch(/both models are the same/i);
    // The provider's default, picked by name above, is still the same model.
    set('llm-key-model', 'claude-big');
    save();
    expect(closed).not.toHaveBeenCalled();
    expect(readLlmKey()).toBeNull();
    set('llm-simple-model', 'claude-small');
    save();
    expect(closed).toHaveBeenCalledWith(false);
  });

  it('on another provider takes its own key, checked like the first', () => {
    open();
    set('llm-key-api-key', 'sk-ant-first');
    fireEvent.click(add()!);
    set('llm-simple-provider', 'mistral');
    save();
    expect(screen.getByRole('alert').textContent).toMatch(/enter an api key/i);
    set('llm-simple-api-key', 'sk-ant-wrong-place');
    save();
    expect(screen.getByRole('alert').textContent).toMatch(/looks like Anthropic.*set to Mistral/i);
    expect(closed).not.toHaveBeenCalled();
    set('llm-simple-api-key', ' mistral-second ');
    set('llm-simple-model', 'mistral-small');
    save();
    expect(readSimpleLlmKey()).toEqual({ provider: 'mistral', apiKey: 'mistral-second', model: 'mistral-small' });
    expect(readLlmKey()).toMatchObject({ provider: 'anthropic', apiKey: 'sk-ant-first' });
    expect(JSON.stringify({ ...window.localStorage })).not.toContain('mistral-second');
  });

  it('takes a local server with its URL', () => {
    open();
    set('llm-key-api-key', 'sk-ant-first');
    fireEvent.click(add()!);
    set('llm-simple-provider', 'local');
    set('llm-simple-api-key', 'ollama');
    set('llm-simple-base-url', 'localhost:11434');
    save();
    expect(screen.getByRole('alert').textContent).toMatch(/must start with http/i);
    set('llm-simple-base-url', 'http://localhost:11434/v1');
    save();
    expect(readSimpleLlmKey()).toEqual({
      provider: 'local', apiKey: 'ollama', model: 'qwen:7b', baseUrl: 'http://localhost:11434/v1',
    });
  });

  it('shows the stored second model again, keeps its key, and removes it only on save', () => {
    writeLlmKey('anthropic', 'sk-ant-first', 'claude-big');
    writeSimpleLlmKey({ provider: 'openai', apiKey: 'sk-second', model: 'gpt-small' });
    open();
    expect(byId('llm-simple-model').value).toBe('gpt-small');
    expect(document.body.innerHTML).not.toContain('sk-second');
    set('llm-simple-model', 'gpt-big');
    save();
    expect(readSimpleLlmKey()).toMatchObject({ apiKey: 'sk-second', model: 'gpt-big' });

    open();
    fireEvent.click(screen.getByRole('button', { name: 'Remove the second model' }));
    fireEvent.click(screen.getByRole('button', { name: /^cancel$/i }));
    expect(readSimpleLlmKey()).not.toBeNull();
    save();
    expect(window.sessionStorage.getItem(SIMPLE_KEY)).toBeNull();
    expect(readLlmKey()?.apiKey).toBe('sk-ant-first');
  });

  it('goes with "Remove key"', () => {
    writeLlmKey('anthropic', 'sk-ant-first');
    writeSimpleLlmKey({ provider: 'openai', apiKey: 'sk-second' });
    open();
    fireEvent.click(screen.getByRole('button', { name: 'Remove key' }));
    expect(byId('llm-simple-provider')).toBeNull();
    save();
    expect(window.sessionStorage.getItem(SIMPLE_KEY)).toBeNull();
  });

  it('is still there, and can be removed, when only the first key was refused', () => {
    const second = { provider: 'mistral', apiKey: 'mistral-second', model: 'mistral-small' } as const;
    writeSimpleLlmKey(second);
    open();
    expect(byId('llm-simple-provider').value).toBe('mistral');
    expect(byId('llm-simple-model').value).toBe('mistral-small');
    set('llm-key-api-key', 'sk-ant-new');
    save();
    expect(readLlmKey()?.apiKey).toBe('sk-ant-new');
    expect(readSimpleLlmKey()).toEqual(second);

    window.sessionStorage.clear();
    writeSimpleLlmKey(second);
    open();
    fireEvent.click(screen.getByRole('button', { name: 'Remove key' }));
    save();
    expect(window.sessionStorage.getItem(SIMPLE_KEY)).toBeNull();
  });

  it('says that it usually costs more with a first model that has a cheap one of its own', () => {
    open();
    expect(screen.queryByText(/usually costs more/)).toBeNull();
    fireEvent.click(add()!);
    expect(screen.getByText(/With Anthropic, OpenAI or Mistral above, this usually costs more, not less/)).toBeTruthy();
  });

  it('is not offered on the free tier or a demo link', async () => {
    open();
    await screen.findByRole('option', { name: /^free/i });
    expect(add()).not.toBeNull();
    set('llm-key-provider', 'free');
    expect(add()).toBeNull();
    set('llm-key-provider', 'anthropic');
    window.sessionStorage.setItem('besser-demo-token', 'demo-token-abc123');
    open();
    expect(byId('llm-key-provider').value).not.toBe('free');
    expect(add()).toBeNull();
  });

  it('is left alone by a dialog without run settings (Knowledge Graph)', () => {
    writeLlmKey('anthropic', 'sk-ant-first');
    writeSimpleLlmKey({ provider: 'anthropic', apiKey: 'sk-ant-first', model: 'claude-small' });
    open({ showRunBudget: false });
    expect(byId('llm-simple-provider')).toBeNull();
    set('llm-key-provider', 'openai');
    set('llm-key-api-key', 'sk-other');
    save();
    expect(readLlmKey()?.provider).toBe('openai');
    expect(readSimpleLlmKey()).toMatchObject({ provider: 'anthropic', apiKey: 'sk-ant-first', model: 'claude-small' });
  });
});

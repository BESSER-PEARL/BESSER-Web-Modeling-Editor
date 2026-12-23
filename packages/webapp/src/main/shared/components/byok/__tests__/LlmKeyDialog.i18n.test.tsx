/**
 * In German, French, Spanish, Catalan and Luxembourgish only the title of the key dialog was translated: the
 * form where the user pastes a paid key, and its privacy statement, stayed in English. Here every translated
 * text is wrapped in ⟦⟧, so whatever is left outside the brackets is hard-coded.
 */
import { createInstance, type i18n as I18n } from 'i18next';
import { I18nextProvider, initReactI18next } from 'react-i18next';
import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { CUSTOM_MODEL_VALUE, LlmKeyDialog, PROVIDER_OPTIONS } from '../LlmKeyDialog';
import { FALLBACK_SMART_GEN_CONFIG, getSpecDrivenConfig, peekSpecDrivenConfig } from '../../../services/specDrivenConfig';
import { writeLlmKey } from '../../../services/llmKeyStorage';

vi.mock('react-toastify', () => ({ toast: { success: vi.fn(), warning: vi.fn() } }));
vi.mock('../../../services/specDrivenConfig', async (importOriginal) => {
  const mod = await importOriginal<typeof import('../../../services/specDrivenConfig')>();
  return { ...mod, getSpecDrivenConfig: vi.fn(), peekSpecDrivenConfig: vi.fn() };
});

let marked: I18n;
beforeAll(async () => {
  marked = createInstance();
  await marked
    .use({ type: 'postProcessor', name: 'mark', process: (value: string) => `⟦${value}⟧` })
    .use(initReactI18next)
    .init({ lng: 'xx', postProcess: ['mark'], interpolation: { escapeValue: false } });
});

beforeEach(() => {
  const config = {
    ...FALLBACK_SMART_GEN_CONFIG,
    providers: [],
    free_tier: {
      available: true,
      model: 'free-a',
      models: [{ id: 'free-a', default: true }, { id: 'free:b', default: false }, { id: 'free-c', default: false }],
    },
  };
  vi.mocked(getSpecDrivenConfig).mockResolvedValue(config);
  vi.mocked(peekSpecDrivenConfig).mockReturnValue(config);
});
afterEach(() => sessionStorage.clear());

const field = (id: string) => document.getElementById(id) as HTMLInputElement;
const pick = (id: string, value: string) => fireEvent.change(field(id), { target: { value } });
const save = () => {
  const buttons = Array.from(document.querySelectorAll('[role="dialog"] button'));
  fireEvent.click(buttons.find((button) => /save/i.test(button.textContent ?? ''))!);
};

/** Text and labels of the dialog that did not come from a translation; names are not translated. */
const hardCoded = () => {
  const dialog = screen.getByRole('dialog').cloneNode(true) as HTMLElement;
  const names = new Set([...PROVIDER_OPTIONS.map((option) => option.label), 'free-c', 'qwen2.5-coder:7b']);
  dialog.querySelectorAll('option, label > span').forEach((el) => names.has(el.textContent ?? '') && el.remove());
  // The shared dialog and secret field bring their own controls.
  dialog.querySelectorAll('.sr-only').forEach((el) => el.remove());
  const labels = Array.from(dialog.querySelectorAll('input, [role="radiogroup"]'))
    .flatMap((el) => [el.getAttribute('placeholder'), el.getAttribute('aria-label')])
    .filter((text): text is string => !!text && !text.startsWith('sk-') && !text.startsWith('http'));
  return [dialog.textContent ?? '', ...labels].map((text) => text.replace(/⟦[^⟧]*⟧/g, '').trim()).filter(Boolean);
};

describe('LlmKeyDialog wording', () => {
  it.each<[string, () => void]>([
    ['as opened, with the run budget', () => fireEvent.click(document.querySelector('[aria-expanded="false"]')!)],
    ['for the free tier', () => pick('llm-key-provider', 'free')],
    ['for a local server', () => pick('llm-key-provider', 'local')],
    ['for Mistral', () => pick('llm-key-provider', 'mistral')],
    ['for a key with an unusual prefix', () => pick('llm-key-api-key', 'abc')],
    ['for a key of another provider', () => {
      pick('llm-key-provider', 'openai');
      pick('llm-key-api-key', 'sk-ant-1');
      save();
    }],
    ['for an empty custom model', () => {
      pick('llm-key-api-key', 'sk-ant-1');
      pick('llm-key-model', CUSTOM_MODEL_VALUE);
      save();
    }],
    ['for an invalid custom model', () => {
      pick('llm-key-api-key', 'sk-ant-1');
      pick('llm-key-model', CUSTOM_MODEL_VALUE);
      pick('llm-key-model-custom', 'not a model');
      save();
    }],
    ['for a local URL without a scheme', () => {
      pick('llm-key-provider', 'local');
      pick('llm-key-api-key', 'ollama');
      pick('llm-key-base-url', 'localhost');
      save();
    }],
  ])('comes from the translations %s', async (_name, act) => {
    render(<I18nextProvider i18n={marked}><LlmKeyDialog open onOpenChange={vi.fn()} /></I18nextProvider>);
    await screen.findByText(/⟦Free — included/);

    act();

    expect(hardCoded()).toEqual([]);
  });

  it('comes from the translations when a saved key is removed', async () => {
    writeLlmKey('anthropic', 'sk-ant-saved', '');
    render(<I18nextProvider i18n={marked}><LlmKeyDialog open onOpenChange={vi.fn()} /></I18nextProvider>);

    fireEvent.click(await screen.findByText(/Remove key/));

    expect(screen.getByRole('status').textContent).toMatch(/^⟦[^⟧]*⟧ ⟦[^⟧]*⟧$/);
    expect(hardCoded()).toEqual([]);
  });
});

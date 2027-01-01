import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';

vi.mock('react-toastify', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
const importImage = vi.hoisted(() => vi.fn(async () => ({ message: 'ok', leftOut: [] as string[] })));
const globalAlert = vi.hoisted(() => vi.fn(async () => undefined));
vi.mock('../../../../shared/services/confirm/globalConfirm', () => ({ globalAlert }));
vi.mock('../../../../features/import/useImportWithAi', () => ({ useImportWithAi: () => importImage }));

import { toast } from 'react-toastify';
import { useAssistantImport } from '../useAssistantImport';
import { readLlmKey, writeLlmKey } from '../../../../shared/services/llmKeyStorage';

const project = { id: 'p' } as any;

// Live report: Image -> model and Knowledge-Graph import asked for an OpenAI
// key every time and ignored the key already set in Settings.
describe('image / KG import API key', () => {
  afterEach(() => {
    sessionStorage.clear();
    localStorage.clear();
    importImage.mockClear();
  });

  it('prefills the OpenAI key set in Settings', () => {
    writeLlmKey('openai', 'sk-settings');
    const { result } = renderHook(() => useAssistantImport({ currentProject: project }));
    act(() => result.current.openAssistantImportDialog('image'));
    expect(result.current.assistantApiKey).toBe('sk-settings');
  });

  it('does not prefill a key for another provider (the endpoints call OpenAI only)', () => {
    writeLlmKey('anthropic', 'sk-ant');
    const { result } = renderHook(() => useAssistantImport({ currentProject: project }));
    act(() => result.current.openAssistantImportDialog('kg'));
    expect(result.current.assistantApiKey).toBe('');
  });

  it('keeps a key typed in the dialog for next time, in sessionStorage only', async () => {
    const { result } = renderHook(() => useAssistantImport({ currentProject: project }));
    act(() => result.current.openAssistantImportDialog('image'));
    act(() => result.current.setAssistantApiKey('sk-typed'));
    const file = new File(['x'], 'd.png', { type: 'image/png' });
    act(() => result.current.handleAssistantFileChange({ target: { files: [file] } } as any));
    await act(() => result.current.handleAssistantImport());
    expect(importImage).toHaveBeenCalledWith('image', file, 'sk-typed');
    expect(readLlmKey()).toMatchObject({ provider: 'openai', apiKey: 'sk-typed' });
    expect(JSON.stringify({ ...localStorage })).not.toContain('sk-typed');

    act(() => result.current.openAssistantImportDialog('image'));
    expect(result.current.assistantApiKey).toBe('sk-typed');
  });
});

describe('what a picture shows and the diagram does not hold', () => {
  beforeEach(() => vi.clearAllMocks());
  afterEach(() => sessionStorage.clear());

  const importPicture = async () => {
    const { result } = renderHook(() => useAssistantImport({ currentProject: project }));
    act(() => result.current.openAssistantImportDialog('image'));
    act(() => result.current.setAssistantApiKey('scripted'));
    act(() => result.current.handleAssistantFileChange({ target: { files: [new File(['x'], 'd.png', { type: 'image/png' })] } } as any));
    await act(() => result.current.handleAssistantImport());
    return result.current;
  };

  it('is listed in a notice that stays until it is closed', async () => {
    importImage.mockResolvedValueOnce({ message: 'Imported', leftOut: ['A dependency.', 'A member of Club.'] });
    const state = await importPicture();
    expect(state.assistantImportMode).toBeNull();
    expect(globalAlert).toHaveBeenCalledExactlyOnceWith({
      title: 'Imported',
      description: expect.stringMatching(/left out[^]*• A dependency\.\n• A member of Club\.$/),
    });
    expect(toast.success).not.toHaveBeenCalled();
  });

  it('shows only the usual message when nothing was left out', async () => {
    await importPicture();
    expect(globalAlert).not.toHaveBeenCalled();
    expect(toast.success).toHaveBeenCalledWith('ok');
  });
});

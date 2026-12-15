import { useEffect, useState } from 'react';
import { LLM_KEY_CHANGED_EVENT, readLlmKey, type LlmKey } from '../../shared/services/llmKeyStorage';

/** The key the user keeps in this browser tab, followed as the key dialog changes it; null without one. */
export function useStoredLlmKey(): LlmKey | null {
  const [key, setKey] = useState(readLlmKey);
  useEffect(() => {
    const update = () => setKey(readLlmKey());
    window.addEventListener(LLM_KEY_CHANGED_EVENT, update);
    return () => window.removeEventListener(LLM_KEY_CHANGED_EVENT, update);
  }, []);
  return key;
}

import { afterEach, describe, expect, it } from 'vitest';

import { assistantTierKey, type DesktopRuntime } from '../desktop';

const withRuntime = (runtime: Partial<DesktopRuntime> | null) => {
  (window as unknown as { besserDesktop?: unknown }).besserDesktop = runtime
    ? { isDesktop: true, runtime: { backendUrl: '', agentWsUrl: '', activeBackend: 'local', ...runtime } }
    : undefined;
};

describe('assistantTierKey', () => {
  afterEach(() => withRuntime(null));

  it('the hosted free tier in a browser and with the hosted agent', () => {
    expect(assistantTierKey()).toBe('assistant.welcome.freeTier');
    withRuntime({ activeAgent: 'hosted' });
    expect(assistantTierKey()).toBe('assistant.welcome.freeTier');
  });

  it('names the engine of the bundled agent', () => {
    withRuntime({ activeAgent: 'local' });
    expect(assistantTierKey()).toBe('assistant.welcome.localAgent');
    withRuntime({ activeAgent: 'local', assistantEngine: 'api-key' });
    expect(assistantTierKey()).toBe('assistant.welcome.localAgent');
    withRuntime({ activeAgent: 'local', assistantEngine: 'claude-code' });
    expect(assistantTierKey()).toBe('assistant.welcome.localClaudeCode');
    withRuntime({ activeAgent: 'local', assistantEngine: 'codex' });
    expect(assistantTierKey()).toBe('assistant.welcome.localCodex');
  });
});

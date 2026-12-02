import { describe, expect, it } from 'vitest';

import { isSecretVariable, secretsLine, splitSecrets } from '../src/backend/stdinSecrets';

describe('stdinSecrets', () => {
  it('knows which variables are secrets', () => {
    for (const name of [
      'BESSER_LOCAL_TOKEN',
      'BESSER_DESKTOP_LLM_KEY',
      'BESSER_DESKTOP_LLM_PROVIDER',
      'GITHUB_CLIENT_SECRET',
      'OPENAI_API_KEY',
      'BESSER_CLI_ENV_ANTHROPIC_API_KEY',
      'BESSER_CLI_ENV_OPENAI_API_KEY',
    ]) {
      expect(isSecretVariable(name)).toBe(true);
    }
    for (const name of ['PATH', 'BESSER_CLI_ENV_CLAUDE_CONFIG_DIR', 'BESSER_CLI_ENV_XDG_CACHE_HOME', 'GITHUB_CLIENT_ID', 'BESSER_LLM_PROVIDER']) {
      expect(isSecretVariable(name)).toBe(false);
    }
  });

  it('moves the secrets out of the environment without changing the input', () => {
    const input = { PATH: '/bin', BESSER_LOCAL_TOKEN: 't', BESSER_DESKTOP_LLM_KEY: '', BESSER_CLI_ENV_ANTHROPIC_API_KEY: 'k' };
    const { env, secrets } = splitSecrets(input);
    expect(env).toEqual({ PATH: '/bin' });
    // An empty value is dropped, not sent.
    expect(secrets).toEqual({ BESSER_LOCAL_TOKEN: 't', BESSER_CLI_ENV_ANTHROPIC_API_KEY: 'k' });
    expect(input.BESSER_LOCAL_TOKEN).toBe('t');
  });

  it('writes one JSON line', () => {
    const line = secretsLine({ A: 'x\ny' });
    expect(line.endsWith('\n')).toBe(true);
    expect(line.indexOf('\n')).toBe(line.length - 1);
    expect(JSON.parse(line)).toEqual({ A: 'x\ny' });
  });
});

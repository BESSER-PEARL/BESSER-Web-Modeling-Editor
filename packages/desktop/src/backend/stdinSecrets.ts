/**
 * Secrets for a sidecar travel on its stdin, not in its environment (review finding S5).
 *
 * A process's initial environment is readable by every process of the same user
 * (`/proc/<pid>/environ`, `ps e`) for the whole life of the process, even after Python removes a
 * variable from `os.environ`. So the app takes these variables out of the environment it spawns a
 * sidecar with and writes them as one JSON line on the sidecar's stdin; the launcher
 * (`python/besser_sidecar.py --secrets-on-stdin`) reads that line before anything else and puts
 * them in `os.environ`, where the backend's and the agent's settings read them. After that line
 * stdin stays the parent-death pipe (see Sidecar.ts).
 *
 *   BESSER_LOCAL_TOKEN                  the per-launch token (localToken.ts)
 *   BESSER_DESKTOP_LLM_KEY / _PROVIDER  the user's key; the agent removes both at startup
 *   BESSER_CLI_ENV_*_API_KEY            a shell key forwarded to an assistant-engine CLI only
 *   GITHUB_CLIENT_SECRET                the build's OAuth app, for the local backend's sign-in
 *   OPENAI_API_KEY                      the backend's OpenAI key (Settings' OpenAI key, or the shell's)
 */
export const SECRETS_ON_STDIN_FLAG = '--secrets-on-stdin';

const SECRET_NAMES = new Set([
  'BESSER_LOCAL_TOKEN',
  'BESSER_DESKTOP_LLM_KEY',
  'BESSER_DESKTOP_LLM_PROVIDER',
  'GITHUB_CLIENT_SECRET',
  'OPENAI_API_KEY',
]);

export function isSecretVariable(name: string): boolean {
  return SECRET_NAMES.has(name) || /^BESSER_CLI_ENV_\w*(API_KEY|TOKEN)$/.test(name);
}

/** Moves the secret variables of `env` into a separate object (neither input is changed). */
export function splitSecrets(env: NodeJS.ProcessEnv): { env: NodeJS.ProcessEnv; secrets: Record<string, string> } {
  const rest: NodeJS.ProcessEnv = {};
  const secrets: Record<string, string> = {};
  for (const [name, value] of Object.entries(env)) {
    if (isSecretVariable(name)) {
      if (value !== undefined && value !== '') secrets[name] = value;
    } else {
      rest[name] = value;
    }
  }
  return { env: rest, secrets };
}

/** The line the launcher reads first. */
export function secretsLine(secrets: Record<string, string>): string {
  return `${JSON.stringify(secrets)}\n`;
}

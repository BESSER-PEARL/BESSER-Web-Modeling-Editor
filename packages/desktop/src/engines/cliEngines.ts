/**
 * Detection of the AI command-line tools the assistant can use as its engine: Claude Code
 * (`claude`) and Codex (`codex`), installed and signed in by the user themselves.
 *
 *   find the executable (PATH, then the usual install locations for the OS)
 *     → `<cli> --version`
 *     → its own sign-in status command: `claude auth status` (JSON), `codex login status`
 *
 * The app never runs a login, never reads, copies or parses the CLIs' credential files and
 * never makes an LLM call to check: the CLI's own status command answers. The user signs in
 * in a terminal with the command Settings shows.
 *
 * Everything here is a pure function over injected `isFile` / `run`, so it is unit-tested
 * without the CLIs; `defaultRun` / `isExecutableFile` are the real ones.
 */
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import type { CliEngine, DesktopText, EngineState, EngineStatus } from '../shared/contract';
import { english } from '../i18n/desktopI18n';

export interface EngineInfo {
  command: string;
  label: string;
  signInCommand: string;
  /** Arguments of the CLI's own sign-in status command. */
  statusArgs: string[];
  /** The variable the CLI reads its config/home directory from (kept as the user set it). */
  homeVariable: string;
  /** Variables of the user's shell the CLI may authenticate with, forwarded to it only. */
  forwardedKeys: string[];
}

export const ENGINE_INFO: Record<CliEngine, EngineInfo> = {
  'claude-code': {
    command: 'claude',
    label: 'Claude Code (your installed CLI)',
    signInCommand: 'claude auth login',
    statusArgs: ['auth', 'status'],
    homeVariable: 'CLAUDE_CONFIG_DIR',
    forwardedKeys: ['ANTHROPIC_API_KEY'],
  },
  codex: {
    command: 'codex',
    label: 'Codex (your installed CLI)',
    signInCommand: 'codex login',
    statusArgs: ['login', 'status'],
    homeVariable: 'CODEX_HOME',
    forwardedKeys: ['OPENAI_API_KEY'],
  },
};

/** Variables a Claude Code session that started the app sets; a child CLI must not inherit them. */
export const HOST_SESSION_VARIABLES = [
  'CLAUDECODE',
  'CLAUDE_CODE_SESSION_ID',
  'CLAUDE_CODE_HOST_SESSION_ID',
  'CLAUDE_CODE_CHILD_SESSION',
  'CLAUDE_CODE_SESSION_ATTENDED',
  'CLAUDE_CODE_MESSAGING_SOCKET',
  'CLAUDE_CODE_MESSAGING_TOKEN',
  'CLAUDE_CODE_EXECPATH',
  'CLAUDE_CODE_ENTRYPOINT',
  'CLAUDE_PID',
  'CLAUDE_AGENT_SDK_VERSION',
  'ELECTRON_RUN_AS_NODE',
];

export interface DetectContext {
  platform: NodeJS.Platform;
  env: NodeJS.ProcessEnv;
  home: string;
}

/**
 * Where to look for an engine's executable, in order: every PATH directory, then the usual
 * install locations (native installers, npm/pnpm/bun/volta globals, Homebrew, WinGet). A GUI
 * app on macOS does not get the shell's PATH, hence the explicit list.
 */
export function executableCandidates(engine: CliEngine, ctx: DetectContext): string[] {
  const win = ctx.platform === 'win32';
  const p = win ? path.win32 : path.posix;
  const command = ENGINE_INFO[engine].command;
  const names = win ? [`${command}.exe`, `${command}.cmd`, command] : [command];
  const pathDirs = (ctx.env.PATH ?? ctx.env.Path ?? '').split(win ? ';' : ':').filter(Boolean);
  const home = ctx.home;
  const extra: string[] = win
    ? [
        p.join(home, '.local', 'bin'),
        ctx.env.APPDATA ? p.join(ctx.env.APPDATA, 'npm') : '',
        ctx.env.LOCALAPPDATA ? p.join(ctx.env.LOCALAPPDATA, 'Microsoft', 'WinGet', 'Links') : '',
        ctx.env.LOCALAPPDATA ? p.join(ctx.env.LOCALAPPDATA, 'pnpm') : '',
        p.join(home, '.bun', 'bin'),
        p.join(home, 'scoop', 'shims'),
      ]
    : [
        p.join(home, '.local', 'bin'),
        p.join(home, '.claude', 'local'),
        p.join(home, '.npm-global', 'bin'),
        p.join(home, '.volta', 'bin'),
        p.join(home, '.bun', 'bin'),
        p.join(home, '.local', 'share', 'pnpm'),
        p.join(home, 'Library', 'pnpm'),
        '/opt/homebrew/bin',
        '/usr/local/bin',
        '/usr/bin',
      ];
  const dirs = [...pathDirs, ...extra.filter(Boolean)];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const dir of dirs) {
    for (const name of names) {
      const candidate = p.join(dir, name);
      if (!seen.has(candidate)) {
        seen.add(candidate);
        out.push(candidate);
      }
    }
  }
  return out;
}

export function isExecutableFile(file: string): boolean {
  try {
    if (!fs.statSync(file).isFile()) return false;
    if (process.platform !== 'win32') fs.accessSync(file, fs.constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

export function findExecutable(engine: CliEngine, ctx: DetectContext, isFile: (p: string) => boolean): string | null {
  return executableCandidates(engine, ctx).find((candidate) => isFile(candidate)) ?? null;
}

export function parseVersion(output: string): string | undefined {
  return /(\d+\.\d+\.\d+[0-9A-Za-z.+-]*)/.exec(output)?.[1];
}

export interface SignIn {
  signedIn: boolean | null;
  method?: string;
}

const CLAUDE_METHODS: Record<string, string> = {
  oauth_token: 'your own login',
  api_key: 'API key',
  apiKey: 'API key',
  api_key_helper: 'API key helper',
};

/** `claude auth status` prints JSON (`{"loggedIn": …, "authMethod": …, "apiProvider": …}`) and exits 1 when signed out. */
export function parseClaudeAuthStatus(stdout: string, exitCode: number | null): SignIn {
  try {
    const status = JSON.parse(stdout.trim()) as { loggedIn?: unknown; authMethod?: unknown; apiProvider?: unknown };
    if (typeof status.loggedIn !== 'boolean') return { signedIn: null };
    const provider = typeof status.apiProvider === 'string' && status.apiProvider !== 'firstParty' ? status.apiProvider : '';
    const method = typeof status.authMethod === 'string' ? (CLAUDE_METHODS[status.authMethod] ?? status.authMethod) : undefined;
    return {
      signedIn: status.loggedIn,
      method: status.loggedIn ? (provider ? `${provider} credentials` : method) : undefined,
    };
  } catch {
    // Not JSON (an older CLI, or an error): the exit status alone does not prove anything.
    void exitCode;
    return { signedIn: null };
  }
}

/** `codex login status` prints "Logged in using ChatGPT" / "… an API key" (exit 0) or "Not logged in" (exit 1). */
export function parseCodexLoginStatus(output: string, exitCode: number | null): SignIn {
  if (/not logged in/i.test(output)) return { signedIn: false };
  const match = /logged in using (.+)/i.exec(output);
  if (match) {
    const how = match[1]!.trim().replace(/\.$/, '');
    return { signedIn: true, method: /api key/i.test(how) ? 'API key' : /chatgpt/i.test(how) ? 'ChatGPT sign-in' : how };
  }
  return { signedIn: exitCode === 0 ? true : null };
}

export interface RunResult {
  code: number | null;
  stdout: string;
  stderr: string;
  /** Spawning failed or the command timed out. */
  error?: string;
}

export type Run = (command: string, args: string[], options: { env: NodeJS.ProcessEnv; timeoutMs: number }) => Promise<RunResult>;

/** The environment the CLIs run with: the app's own (HOME and the CLIs' config variables untouched). */
export function cliEnvironment(base: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const env = { ...base };
  for (const name of HOST_SESSION_VARIABLES) delete env[name];
  return env;
}

/**
 * How `defaultRun` starts `command`. A Windows .cmd/.bat shim (npm global installs) needs
 * a space (C:\Users\Jane Doe\...) broke and a path with `&` ran a second command. The path
 * a space ("C:\\Users\\Jane Doe\\...") broke and a path with `&` ran a second command. The path
 * is quoted for cmd.exe; `"` cannot occur in a Windows path, and `%` (expanded even inside
 * quotes) is refused, as is any argument that is not a plain word.
 */
export function commandLine(
  command: string,
  args: string[],
  platform: NodeJS.Platform = process.platform,
): { file: string; args: string[]; shell: boolean } | { error: string } {
  if (!(platform === 'win32' && /\.(cmd|bat)$/i.test(command))) return { file: command, args, shell: false };
  if (/["%\r\n]/.test(command)) return { error: `Cannot run ${command} through cmd.exe (its path contains " or %).` };
  if (!args.every((arg) => /^[\w.=-]+$/.test(arg))) return { error: 'Refusing to pass a non-word argument through cmd.exe.' };
  return { file: `"${command}"`, args, shell: true };
}

export const defaultRun: Run = (command, args, options) =>
  new Promise((resolve) => {
    const line = commandLine(command, args);
    if ('error' in line) {
      resolve({ code: null, stdout: '', stderr: '', error: line.error });
      return;
    }
    execFile(
      line.file,
      line.args,
      {
        env: options.env,
        timeout: options.timeoutMs,
        windowsHide: true,
        shell: line.shell,
        encoding: 'utf8',
        maxBuffer: 1 << 20,
      },
      (error, stdout, stderr) => {
        const code = error ? (typeof error.code === 'number' ? error.code : null) : 0;
        resolve({
          code,
          stdout: String(stdout ?? ''),
          stderr: String(stderr ?? ''),
          error: error && code === null ? error.message : undefined,
        });
      },
    );
  });

export interface DetectOptions extends DetectContext {
  enabled: boolean;
  isFile?: (p: string) => boolean;
  run?: Run;
  timeoutMs?: number;
  now?: () => Date;
}

/** The sign-in method `parseClaudeAuthStatus` / `parseCodexLoginStatus` name, as a key (else the words as they are). */
export function methodText(method: string): string | { key: string } {
  const known: Record<string, string> = {
    'your own login': 'engines.method.ownLogin',
    'API key': 'engines.method.apiKey',
    'API key helper': 'engines.method.apiKeyHelper',
    'ChatGPT sign-in': 'engines.method.chatgpt',
  };
  return known[method] ? { key: known[method] } : method;
}

/** Find, version-check and sign-in-check one engine. Never throws. */
export async function detectEngine(engine: CliEngine, options: DetectOptions): Promise<EngineStatus> {
  const info = ENGINE_INFO[engine];
  const base = {
    engine,
    label: info.label,
    signInCommand: info.signInCommand,
    checkedAt: (options.now ?? (() => new Date()))().toISOString(),
  };
  // Settings shows `text` in the app's language; `message` is its English (logs, tests).
  const status = (state: EngineState, text: DesktopText, extra: Partial<EngineStatus> = {}): EngineStatus => ({
    ...base,
    state,
    message: english(text),
    text,
    ...extra,
  });
  const command = info.signInCommand;
  if (!options.enabled) return status('disabled', { key: 'engines.status.disabled' });

  const executable = findExecutable(engine, options, options.isFile ?? isExecutableFile);
  if (!executable) return status('not-installed', { key: 'engines.status.notFound', vars: { command } });
  const run = options.run ?? defaultRun;
  const env = cliEnvironment(options.env);
  const timeoutMs = options.timeoutMs ?? 20_000;
  const versionRun = await run(executable, ['--version'], { env, timeoutMs });
  const version = parseVersion(`${versionRun.stdout}\n${versionRun.stderr}`);
  if (versionRun.error || (versionRun.code !== 0 && !version)) {
    const detail = (versionRun.error || versionRun.stderr || `exit ${versionRun.code}`).trim().slice(0, 200);
    return status('not-installed', { key: 'engines.status.doesNotRun', vars: { path: executable, detail } }, { path: executable });
  }
  const statusRun = await run(executable, info.statusArgs, { env, timeoutMs });
  const signIn =
    engine === 'claude-code'
      ? parseClaudeAuthStatus(statusRun.stdout, statusRun.code)
      : parseCodexLoginStatus(`${statusRun.stdout}\n${statusRun.stderr}`, statusRun.code);
  const found = { path: executable, version };
  const withVersion = (key: string, vars: DesktopText['vars'] = {}): DesktopText =>
    version ? { key: `${key}Version`, vars: { ...vars, version } } : { key, vars };
  if (signIn.signedIn === false) {
    return status('needs-sign-in', withVersion('engines.status.needsSignIn', { command }), found);
  }
  if (signIn.signedIn === null) {
    return status('unknown', withVersion('engines.status.unknown', { command }), found);
  }
  const ready = signIn.method
    ? withVersion('engines.status.readyWith', { method: methodText(signIn.method) })
    : withVersion('engines.status.ready');
  return status('ready', ready, { ...found, authMethod: signIn.method });
}

export const homeDir = (): string => os.homedir();

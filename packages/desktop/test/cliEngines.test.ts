import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { localize, translate } from '../src/i18n/desktopI18n';

import {
  ENGINE_INFO,
  cliEnvironment,
  commandLine,
  detectEngine,
  executableCandidates,
  findExecutable,
  parseClaudeAuthStatus,
  parseCodexLoginStatus,
  parseVersion,
  type Run,
  type RunResult,
} from '../src/engines/cliEngines';

const linux = { platform: 'linux' as const, env: { PATH: '/usr/bin:/opt/node/bin' }, home: '/home/u' };
const win = {
  platform: 'win32' as const,
  env: { Path: 'C:\\Windows', APPDATA: 'C:\\Users\\u\\AppData\\Roaming', LOCALAPPDATA: 'C:\\Users\\u\\AppData\\Local' },
  home: 'C:\\Users\\u',
};

// What the real CLIs print (Claude Code 2.1, Codex 0.170).
const CLAUDE_SIGNED_OUT = JSON.stringify({ loggedIn: false, authMethod: 'none', apiProvider: 'firstParty' });
const CLAUDE_SIGNED_IN = JSON.stringify({ loggedIn: true, authMethod: 'oauth_token', apiProvider: 'firstParty' });

function fakeRun(table: Record<string, RunResult>, calls: string[][] = []): Run {
  return async (command, args, options) => {
    calls.push([command, ...args]);
    expect(options.env.CLAUDECODE).toBeUndefined();
    return table[args.join(' ')] ?? { code: 1, stdout: '', stderr: 'unknown command' };
  };
}

describe('CLI engine detection: where to look', () => {
  it('tries PATH first, then the usual install locations (POSIX)', () => {
    const list = executableCandidates('claude-code', linux);
    expect(list.slice(0, 2)).toEqual(['/usr/bin/claude', '/opt/node/bin/claude']);
    expect(list).toEqual(
      expect.arrayContaining(['/home/u/.local/bin/claude', '/home/u/.claude/local/claude', '/opt/homebrew/bin/claude', '/home/u/.volta/bin/claude']),
    );
    expect(new Set(list).size).toBe(list.length);
  });

  it('knows Windows executables, npm .cmd shims and WinGet links', () => {
    const list = executableCandidates('codex', win);
    expect(list[0]).toBe('C:\\Windows\\codex.exe');
    expect(list).toEqual(
      expect.arrayContaining([
        'C:\\Users\\u\\AppData\\Roaming\\npm\\codex.cmd',
        'C:\\Users\\u\\AppData\\Local\\Microsoft\\WinGet\\Links\\codex.exe',
      ]),
    );
  });

  it('returns the first candidate that exists', () => {
    expect(findExecutable('codex', linux, (p) => p === '/home/u/.npm-global/bin/codex')).toBe('/home/u/.npm-global/bin/codex');
    expect(findExecutable('codex', linux, () => false)).toBeNull();
  });
});

describe('CLI engine detection: parsing the CLIs own output', () => {
  it('reads versions', () => {
    expect(parseVersion('2.1.327 (Claude Code)')).toBe('2.1.327');
    expect(parseVersion('codex-cli 0.170.0')).toBe('0.170.0');
    expect(parseVersion('nothing')).toBeUndefined();
  });

  it('reads claude auth status (JSON, exit 1 when signed out)', () => {
    expect(parseClaudeAuthStatus(CLAUDE_SIGNED_OUT, 1)).toEqual({ signedIn: false, method: undefined });
    expect(parseClaudeAuthStatus(CLAUDE_SIGNED_IN, 0)).toEqual({ signedIn: true, method: 'your own login' });
    expect(parseClaudeAuthStatus(JSON.stringify({ loggedIn: true, authMethod: 'api_key' }), 0).method).toBe('API key');
    expect(parseClaudeAuthStatus(JSON.stringify({ loggedIn: true, apiProvider: 'bedrock' }), 0).method).toBe('bedrock credentials');
    expect(parseClaudeAuthStatus('error: unknown command', 1)).toEqual({ signedIn: null });
  });

  it('reads codex login status', () => {
    expect(parseCodexLoginStatus('Not logged in', 1)).toEqual({ signedIn: false });
    expect(parseCodexLoginStatus('Logged in using ChatGPT', 0)).toEqual({ signedIn: true, method: 'ChatGPT sign-in' });
    expect(parseCodexLoginStatus('Logged in using an API key - sk-…', 0)).toEqual({ signedIn: true, method: 'API key' });
    expect(parseCodexLoginStatus('', 2)).toEqual({ signedIn: null });
  });

  it('runs the CLIs without a host Claude Code session and with HOME untouched', () => {
    const env = cliEnvironment({ HOME: '/home/u', CLAUDE_CONFIG_DIR: '/c', CLAUDECODE: '1', CLAUDE_CODE_SESSION_ID: 's' });
    expect(env).toEqual({ HOME: '/home/u', CLAUDE_CONFIG_DIR: '/c' });
  });
});

describe('detectEngine', () => {
  const base = { ...linux, isFile: (p: string) => p === '/opt/node/bin/claude' || p === '/opt/node/bin/codex', now: () => new Date(0) };

  it('disabled by the build: nothing is run', async () => {
    const calls: string[][] = [];
    const status = await detectEngine('claude-code', { ...base, enabled: false, run: fakeRun({}, calls) });
    expect(status.state).toBe('disabled');
    expect(calls).toEqual([]);
  });

  it('not installed', async () => {
    const status = await detectEngine('claude-code', { ...base, isFile: () => false, enabled: true, run: fakeRun({}) });
    expect(status).toMatchObject({ state: 'not-installed', signInCommand: 'claude auth login', label: 'Claude Code (your installed CLI)' });
  });

  it('installed but not signed in: says which command to run, runs only --version and the status command', async () => {
    const calls: string[][] = [];
    const run = fakeRun(
      { '--version': { code: 0, stdout: '2.1.327 (Claude Code)\n', stderr: '' }, 'auth status': { code: 1, stdout: CLAUDE_SIGNED_OUT, stderr: '' } },
      calls,
    );
    const status = await detectEngine('claude-code', { ...base, enabled: true, run });
    expect(status).toMatchObject({ state: 'needs-sign-in', path: '/opt/node/bin/claude', version: '2.1.327' });
    expect(status.message).toContain('`claude auth login`');
    expect(status.text).toEqual({
      key: 'engines.status.needsSignInVersion',
      vars: { command: 'claude auth login', version: '2.1.327' },
    });
    expect(localize('de', status.text!)).toContain('nicht angemeldet');
    expect(calls).toEqual([
      ['/opt/node/bin/claude', '--version'],
      ['/opt/node/bin/claude', 'auth', 'status'],
    ]);
  });

  it('ready', async () => {
    const run = fakeRun({
      '--version': { code: 0, stdout: 'codex-cli 0.170.0', stderr: '' },
      'login status': { code: 0, stdout: '', stderr: 'Logged in using ChatGPT' },
    });
    const status = await detectEngine('codex', { ...base, enabled: true, run });
    expect(status).toMatchObject({ state: 'ready', version: '0.170.0', authMethod: 'ChatGPT sign-in', signInCommand: 'codex login' });
    expect(status.message).toBe('Installed 0.170.0, signed in (ChatGPT sign-in).');
    expect(status.text).toEqual({
      key: 'engines.status.readyWithVersion',
      vars: { version: '0.170.0', method: { key: 'engines.method.chatgpt' } },
    });
    // Settings shows it in the app's language, the engine's name too.
    expect(localize('fr', status.text!)).toBe('Installé (0.170.0), connecté (connexion ChatGPT).');
    expect(translate('fr', `engines.${status.engine}.label`)).toBe('Codex (votre CLI installée)');
  });

  it('an executable that does not run is reported as such', async () => {
    const run: Run = async () => ({ code: null, stdout: '', stderr: '', error: 'spawn EACCES' });
    const status = await detectEngine('codex', { ...base, enabled: true, run });
    expect(status.state).toBe('not-installed');
    expect(status.message).toContain('EACCES');
  });

  it('an unreadable status is unknown, not a failure', async () => {
    const run = fakeRun({ '--version': { code: 0, stdout: '1.0.0', stderr: '' }, 'auth status': { code: 0, stdout: 'ok', stderr: '' } });
    expect((await detectEngine('claude-code', { ...base, enabled: true, run })).state).toBe('unknown');
  });

  it('the info table names no model and no credential location', () => {
    for (const info of Object.values(ENGINE_INFO)) {
      expect(JSON.stringify(info)).not.toMatch(/credentials|auth\.json|\.claude\.json|keychain/i);
    }
    expect(path.basename(ENGINE_INFO['claude-code'].command)).toBe('claude');
  });
});

describe('commandLine (how a CLI is started)', () => {
  it('runs executables directly, without a shell', () => {
    expect(commandLine('/usr/local/bin/claude', ['--version'], 'linux')).toEqual({
      file: '/usr/local/bin/claude',
      args: ['--version'],
      shell: false,
    });
    expect(commandLine('C:\\Program Files\\Codex\\codex.exe', ['login', 'status'], 'win32')).toMatchObject({ shell: false });
  });

  it('quotes a Windows .cmd shim for cmd.exe, so spaces and & stay in the path', () => {
    expect(commandLine('C:\\Users\\Jane Doe\\AppData\\Roaming\\npm\\claude.cmd', ['auth', 'status'], 'win32')).toEqual({
      file: '"C:\\Users\\Jane Doe\\AppData\\Roaming\\npm\\claude.cmd"',
      args: ['auth', 'status'],
      shell: true,
    });
    expect(commandLine('C:\\A&B\\npm\\codex.CMD', ['--version'], 'win32')).toMatchObject({ file: '"C:\\A&B\\npm\\codex.CMD"', shell: true });
  });

  it('refuses what cmd.exe would still interpret', () => {
    expect(commandLine('C:\\100%\\npm\\claude.cmd', ['--version'], 'win32')).toHaveProperty('error');
    expect(commandLine('C:\\npm\\claude.cmd', ['--x & calc'], 'win32')).toHaveProperty('error');
  });
});

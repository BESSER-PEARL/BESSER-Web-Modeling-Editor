/**
 * The IPC handlers check where each call comes from (src/app/ipcHandlers.ts): the editor gets
 * the local token, the desktop pages never do, and Settings' channels refuse the editor.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const handlers = new Map<string, (event: unknown, ...args: unknown[]) => unknown>();
const listeners = new Map<string, (event: unknown, ...args: unknown[]) => void>();

vi.mock('electron', () => ({
  app: { getVersion: () => '0.0.0-test' },
  dialog: {},
  shell: { showItemInFolder: vi.fn(), openPath: vi.fn() },
  ipcMain: {
    handle: (channel: string, fn: (event: unknown, ...args: unknown[]) => unknown) => handlers.set(channel, fn),
    on: (channel: string, fn: (event: unknown, ...args: unknown[]) => void) => listeners.set(channel, fn),
  },
}));

import { registerIpc, type IpcHost } from '../src/app/ipcHandlers';
import { shownUrl } from '../src/app/requestLog';
import { IPC, type DesktopRuntime } from '../src/shared/contract';

const EDITOR = { senderFrame: { url: 'app://besser/' } };
const PAGES = { senderFrame: { url: 'app://desktop/settings.html' } };
const OTHER = { senderFrame: { url: 'https://example.com/' } };

const runtime: DesktopRuntime = {
  backendUrl: 'http://127.0.0.1:19000/besser_api',
  agentWsUrl: 'ws://127.0.0.1:19010',
  activeBackend: 'local',
  activeAgent: 'local',
  localToken: 'secret-token',
};

function makeHost(): IpcHost & { settingsData: Record<string, unknown> } {
  const settingsData: Record<string, unknown> = { language: '', theme: 'system' };
  return {
    settingsData,
    devServerUrl: undefined,
    logsDir: '/tmp/logs',
    iconPath: undefined,
    settings: {
      get: () => settingsData,
      update: (patch: Record<string, unknown>) => Object.assign(settingsData, patch),
    } as unknown as IpcHost['settings'],
    keyStore: { info: () => ({ configured: false }) } as unknown as IpcHost['keyStore'],
    engines: { statuses: async () => [] } as unknown as IpcHost['engines'],
    backend: { getStatus: () => ({ state: 'ready' }) } as unknown as IpcHost['backend'],
    bundled: null,
    files: { reveal: () => null } as unknown as IpcHost['files'],
    pages: { openSettings: vi.fn(), reloadAll: vi.fn() } as unknown as IpcHost['pages'],
    githubSignIn: { forget: vi.fn(async () => undefined) } as unknown as IpcHost['githubSignIn'],
    hasGitHubOAuthApp: false,
    updater: {} as IpcHost['updater'],
    runtime: () => runtime,
    runtimeInfo: () => ({}) as ReturnType<IpcHost['runtimeInfo']>,
    mainWindow: () => null,
    language: () => 'en',
    editorReady: vi.fn(),
    applyTheme: vi.fn(),
    restartBackend: vi.fn(async () => undefined),
    useHostedAssistant: vi.fn(async () => undefined),
    focus: vi.fn(),
    log: vi.fn(),
  };
}

describe('registerIpc', () => {
  let host: ReturnType<typeof makeHost>;
  beforeEach(() => {
    handlers.clear();
    listeners.clear();
    host = makeHost();
    registerIpc(host);
  });

  const runtimeFor = (event: object) => {
    const e = { ...event, returnValue: undefined as unknown };
    listeners.get(IPC.runtimeSync)!(e);
    return e.returnValue as DesktopRuntime | null;
  };

  it('hands the local token to the editor only', () => {
    expect(runtimeFor(EDITOR)?.localToken).toBe('secret-token');
    expect(runtimeFor(PAGES)).not.toBeNull();
    expect(runtimeFor(PAGES)?.localToken).toBeUndefined();
    expect(runtimeFor(OTHER)).toBeNull();
  });

  it("hands the assistant's notice over in the app's language", () => {
    const noticed = { ...runtime, assistantNotice: 'english', assistantNoticeText: { key: 'notices.needsKey' } };
    host.runtime = () => noticed;
    host.language = () => 'fr';
    expect(runtimeFor(EDITOR)?.assistantNotice).toMatch(/^L’assistant s’exécute sur cet ordinateur/);
    expect(runtimeFor(PAGES)?.assistantNotice).toMatch(/^L’assistant/);
  });

  it("refuses Settings' channels to the editor and to other origins", async () => {
    const get = handlers.get(IPC.settingsGet)!;
    await expect(get(PAGES)).resolves.toMatchObject({ logsDir: '/tmp/logs' });
    expect(() => get(EDITOR)).toThrow(/Blocked/);
    expect(() => get(OTHER)).toThrow(/Blocked/);
  });

  it('takes the language from the editor only, and re-renders the pages', () => {
    listeners.get(IPC.setLanguage)!(PAGES, 'fr');
    expect(host.settingsData.language).toBe('');
    listeners.get(IPC.setLanguage)!(EDITOR, 'xx');
    expect(host.settingsData.language).toBe('');
    listeners.get(IPC.setLanguage)!(EDITOR, 'fr');
    expect(host.settingsData.language).toBe('fr');
    expect(host.pages.reloadAll).toHaveBeenCalledTimes(1);
  });

  it("follows the editor's theme toggle, from the editor only, and remembers it", () => {
    listeners.get(IPC.setTheme)!(PAGES, 'dark');
    listeners.get(IPC.setTheme)!(EDITOR, 'system');
    listeners.get(IPC.setTheme)!(EDITOR, 'purple');
    expect(host.applyTheme).not.toHaveBeenCalled();
    expect(host.settingsData.theme).toBe('system');
    listeners.get(IPC.setTheme)!(EDITOR, 'dark');
    expect(host.applyTheme).toHaveBeenCalledWith('dark');
    expect(host.settingsData.theme).toBe('dark');
  });

  it("forgets the auth window's GitHub sign-in when the editor signs out, for the editor only", async () => {
    const signOut = handlers.get(IPC.githubSignOut)!;
    expect(() => signOut(PAGES)).toThrow(/Blocked/);
    expect(() => signOut(OTHER)).toThrow(/Blocked/);
    expect(host.githubSignIn.forget).not.toHaveBeenCalled();
    await signOut(EDITOR);
    expect(host.githubSignIn.forget).toHaveBeenCalledTimes(1);
  });

  it('keeps the app-managed settings out of a Settings save', async () => {
    await handlers.get(IPC.settingsSave)!(PAGES, {
      language: 'de',
      theme: 'dark',
      recentFiles: ['/x'],
      checkForUpdatesOnStart: false,
    });
    expect(host.settingsData).toMatchObject({ language: '', theme: 'system', checkForUpdatesOnStart: false });
    expect(host.settingsData.recentFiles).toBeUndefined();
  });
});

describe('request log', () => {
  it('drops the query and fragment (the agent token is a query parameter)', () => {
    expect(shownUrl('ws://127.0.0.1:19010/?token=abc#x')).toBe('ws://127.0.0.1:19010/');
    expect(shownUrl('not a url')).toBe('not a url');
  });
});

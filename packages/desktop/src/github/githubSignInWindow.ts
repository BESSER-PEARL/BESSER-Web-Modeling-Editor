/**
 * The auth window of the desktop GitHub sign-in (see githubAuthFlow.ts).
 *
 * A plain, unprivileged BrowserWindow: no preload, sandboxed, its own session partition (GitHub's
 * cookies stay out of the editor's session, and the editor's storage out of GitHub's pages),
 * window.open denied, only the backend and https pages allowed. Requests to this launch's local
 * backend get the local token header (the flow's requests are top-level navigations, which the
 * webapp cannot decorate). The redirect that carries the result is cancelled and read, never
 * loaded.
 */
import { BrowserWindow, session as electronSession } from 'electron';

import type { GitHubSignInResult } from '../shared/contract';
import { LOCAL_TOKEN_HEADER } from '../backend/localToken';
import { githubLoginUrl, isAllowedAuthPage, parseCallbackUrl } from './githubAuthFlow';

export const AUTH_PARTITION = 'persist:besser-github-auth';

export interface SignInWindowOptions {
  backendUrl: string;
  /** The local token, when `backendUrl` is this launch's local backend. */
  localToken?: string;
  parent: BrowserWindow | null;
  icon?: string;
  title: string;
  log: (message: string) => void;
  /** Gives up after this long (the user walked away). */
  timeoutMs?: number;
}

export class GitHubSignInWindow {
  private window: BrowserWindow | null = null;
  private pending: Promise<GitHubSignInResult> | null = null;

  /** One sign-in at a time: a second request focuses the open window and shares its result. */
  run(options: SignInWindowOptions): Promise<GitHubSignInResult> {
    if (this.pending && this.window && !this.window.isDestroyed()) {
      this.window.focus();
      return this.pending;
    }
    this.pending = this.open(options).finally(() => {
      this.pending = null;
    });
    return this.pending;
  }

  /**
   * Sign-out: close a sign-in in progress and clear the auth partition (GitHub's cookies and
   * storage), so the next sign-in shows GitHub's login instead of reusing the last account. The
   * editor forgets its own session (`besser_github_session`) and tells the backend itself.
   */
  async forget(): Promise<void> {
    if (this.window && !this.window.isDestroyed()) this.window.close();
    await electronSession.fromPartition(AUTH_PARTITION).clearStorageData();
  }

  private open(options: SignInWindowOptions): Promise<GitHubSignInResult> {
    const backendOrigin = new URL(options.backendUrl).origin;
    const ses = electronSession.fromPartition(AUTH_PARTITION);
    ses.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
    ses.webRequest.onBeforeSendHeaders((details, callback) => {
      const headers = { ...details.requestHeaders };
      let sameBackend = false;
      try {
        sameBackend = new URL(details.url).origin === backendOrigin;
      } catch {
        // not a URL we decorate
      }
      if (options.localToken && sameBackend) headers[LOCAL_TOKEN_HEADER] = options.localToken;
      callback({ requestHeaders: headers });
    });

    const win = new BrowserWindow({
      width: 520,
      height: 720,
      parent: options.parent ?? undefined,
      modal: false,
      title: options.title,
      icon: options.icon,
      autoHideMenuBar: true,
      webPreferences: {
        partition: AUTH_PARTITION,
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        webSecurity: true,
        webviewTag: false,
        navigateOnDragDrop: false,
      },
    });
    win.setMenuBarVisibility(false);
    this.window = win;

    return new Promise<GitHubSignInResult>((resolve) => {
      let settled = false;
      const finish = (result: GitHubSignInResult) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        options.log(`GitHub sign-in: ${result.status}${result.status === 'error' ? ` (${result.error})` : ''}.`);
        if (!win.isDestroyed()) win.destroy();
        if (this.window === win) this.window = null;
        resolve(result);
      };
      const timer = setTimeout(() => finish({ status: 'error', error: 'timeout' }), options.timeoutMs ?? 10 * 60_000);

      const onNavigate = (event: Electron.Event, url: string) => {
        const result = parseCallbackUrl(url);
        if (result) {
          event.preventDefault();
          finish(result);
          return;
        }
        if (!isAllowedAuthPage(url, options.backendUrl)) {
          event.preventDefault();
          options.log(`GitHub sign-in: blocked a navigation to ${new URL(url).origin}.`);
        }
      };
      win.webContents.on('will-navigate', onNavigate);
      win.webContents.on('will-redirect', onNavigate);
      win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
      win.webContents.on('will-attach-webview', (event) => event.preventDefault());
      win.webContents.on('did-fail-load', (_event, code, description, url, isMainFrame) => {
        // -3 = aborted (our own cancel of the result redirect).
        if (isMainFrame && code !== -3) options.log(`GitHub sign-in: ${description} loading ${new URL(url).origin}.`);
      });
      win.on('closed', () => finish({ status: 'cancelled' }));

      const start = githubLoginUrl(options.backendUrl);
      options.log(`GitHub sign-in: opening ${backendOrigin}.`);
      void win.loadURL(start).catch(() => undefined);
    });
  }
}

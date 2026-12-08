import { afterEach, describe, expect, it, vi } from 'vitest';

const reportError = vi.hoisted(() => vi.fn());
vi.mock('../../errors/reportError', () => ({ reportError }));
vi.mock('react-toastify', () => ({ toast: { success: vi.fn() } }));
const logOutOfGitHub = vi.hoisted(() => vi.fn(async (_session: string) => ({})));
vi.mock('../../../api/github', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../api/github')>()),
  logOutOfGitHub,
}));

import { getGitHubAuthState, resetGitHubAuthForTests, signInWithGitHub, signOutOfGitHub } from '../githubAuth';
import type { DesktopGitHubSignInResult } from '../../../types/desktop';

const SESSION = 'z'.repeat(24);

const withDesktop = (result: DesktopGitHubSignInResult) => {
  const signIn = vi.fn(async () => result);
  const signOut = vi.fn(async () => undefined);
  (window as unknown as { besserDesktop?: unknown }).besserDesktop = {
    isDesktop: true,
    runtime: { backendUrl: 'https://editor.besser-pearl.org/besser_api', agentWsUrl: '', activeBackend: 'hosted' },
    signInWithGitHub: signIn,
    signOutOfGitHub: signOut,
  };
  return Object.assign(signIn, { signOut });
};

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

afterEach(() => {
  delete (window as unknown as { besserDesktop?: unknown }).besserDesktop;
  resetGitHubAuthForTests();
  sessionStorage.clear();
  localStorage.clear();
  reportError.mockClear();
});

describe('GitHub sign-in in the desktop app', () => {
  it('signs in through the app’s auth window, without leaving the page', async () => {
    const href = window.location.href;
    const signIn = withDesktop({ status: 'signed-in', session: SESSION, username: 'octocat' });
    signInWithGitHub('test');
    expect(getGitHubAuthState().redirecting).toBe(true);
    await settle();
    expect(signIn).toHaveBeenCalledTimes(1);
    expect(window.location.href).toBe(href);
    expect(getGitHubAuthState()).toMatchObject({
      status: 'signed-in',
      session: SESSION,
      username: 'octocat',
      redirecting: false,
    });
  });

  it('stores the session for every window, and sign-out clears it and the auth window’s sign-in', async () => {
    const signIn = withDesktop({ status: 'signed-in', session: SESSION, username: 'octocat' });
    signInWithGitHub('test');
    await settle();
    expect(localStorage.getItem('besser_github_session')).toBe(SESSION);
    expect(localStorage.getItem('github_username')).toBe('octocat');

    await signOutOfGitHub();
    expect(getGitHubAuthState().status).toBe('signed-out');
    expect(localStorage.getItem('besser_github_session')).toBeNull();
    expect(localStorage.getItem('github_username')).toBeNull();
    expect(signIn.signOut).toHaveBeenCalledTimes(1);
    expect(logOutOfGitHub).toHaveBeenCalledWith(SESSION);
  });

  it('a closed auth window just ends the attempt', async () => {
    withDesktop({ status: 'cancelled' });
    signInWithGitHub('test');
    await settle();
    expect(getGitHubAuthState()).toMatchObject({ status: 'signed-out', redirecting: false });
    expect(reportError).not.toHaveBeenCalled();
  });

  it('reports an OAuth error and a backend that cannot sign in', async () => {
    withDesktop({ status: 'error', error: 'access_denied' });
    signInWithGitHub('test');
    await settle();
    expect(reportError).toHaveBeenCalledTimes(1);
    expect(getGitHubAuthState().status).toBe('signed-out');

    withDesktop({ status: 'unavailable', reason: 'local-backend-without-oauth-app' });
    signInWithGitHub('test');
    await settle();
    expect(reportError).toHaveBeenCalledTimes(2);
    expect(getGitHubAuthState().redirecting).toBe(false);
  });

  it('rejects a malformed session from the window', async () => {
    withDesktop({ status: 'signed-in', session: 'bad!', username: 'octocat' });
    signInWithGitHub('test');
    await settle();
    expect(getGitHubAuthState().status).toBe('signed-out');
  });
});

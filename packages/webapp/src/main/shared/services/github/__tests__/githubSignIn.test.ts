/**
 * A GitHub sign-in belongs to the tab that started it: the callback brings a one-time code, and
 * only this tab holds the verifier the backend exchanges it with. The session and the account
 * name come from the backend, never from the URL.
 */
import { createHash } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const toastSuccess = vi.hoisted(() => vi.fn());
const reportError = vi.hoisted(() => vi.fn());
vi.mock('react-toastify', () => ({ toast: { success: toastSuccess } }));
vi.mock('../../errors/reportError', () => ({ reportError }));
// jsdom only navigates within the page, so the backend is a fragment of it.
vi.mock('../../../constants/constant', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../constants/constant')>()),
  BACKEND_URL: '#backend',
}));

import i18n from '../../../i18n';
import { getGitHubAuthState, resetGitHubAuthForTests, signInWithGitHub, startGitHubAuth } from '../githubAuth';

const SESSION = 'session_token_1234567890';
const VERIFIER_KEY = 'besser_github_sign_in_verifier';
const fetchMock = vi.fn();

const answer = (status: number, body: unknown) =>
  fetchMock.mockImplementation(async () => new Response(JSON.stringify(body), { status }));

const land = (url: string) => {
  window.history.replaceState({}, '', url);
  startGitHubAuth();
};

const storeSession = () => {
  localStorage.setItem('besser_github_session', SESSION);
  localStorage.setItem('besser_github_session_timestamp', String(Date.now()));
  localStorage.setItem('github_username', 'octocat');
};

beforeEach(() => {
  resetGitHubAuthForTests();
  sessionStorage.clear();
  localStorage.clear();
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  fetchMock.mockReset();
  toastSuccess.mockReset();
  reportError.mockReset();
  window.history.replaceState({}, '', '/');
});

describe('starting a GitHub sign-in', () => {
  it('keeps a random verifier in this tab and sends its hash', async () => {
    await signInWithGitHub('test');

    const verifier = sessionStorage.getItem(VERIFIER_KEY)!;
    expect(verifier).toMatch(/^[\w-]{43}$/);
    const challenge = createHash('sha256').update(verifier).digest('base64url');
    expect(window.location.hash).toBe(`#backend/github/auth/login?challenge=${challenge}`);
    expect(localStorage.length).toBe(0);

    await signInWithGitHub('test');
    expect(sessionStorage.getItem(VERIFIER_KEY)).not.toBe(verifier);
  });

  it('asks for https where the browser offers no Web Crypto', async () => {
    vi.stubGlobal('crypto', { getRandomValues: (bytes: Uint8Array) => bytes });
    await signInWithGitHub('test');
    expect(reportError).toHaveBeenCalledTimes(1);
    expect(reportError.mock.calls[0][0]).toMatch(/Open the editor over https or on localhost/);
    expect(getGitHubAuthState().redirecting).toBe(false);
  });

  it('says so when the browser blocks storage', async () => {
    vi.stubGlobal('sessionStorage', { setItem: () => { throw new Error('denied'); } });
    await signInWithGitHub('test');
    expect(reportError).toHaveBeenCalledWith(i18n.t('github.toasts.authFailed'), expect.anything());
    expect(getGitHubAuthState().redirecting).toBe(false);
  });
});

describe('returning from GitHub', () => {
  it('exchanges the code with the verifier and takes the account from the backend', async () => {
    sessionStorage.setItem(VERIFIER_KEY, 'the-verifier');
    answer(200, { session_id: SESSION, username: 'octocat', avatar_url: null });

    land('/#github_code=the-code&username=someone-else');

    expect(getGitHubAuthState().status).toBe('checking');
    expect(toastSuccess).not.toHaveBeenCalled();
    await vi.waitFor(() => expect(getGitHubAuthState()).toMatchObject({ status: 'signed-in', username: 'octocat', session: SESSION }));
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('#backend/github/auth/session');
    expect(JSON.parse(init.body)).toEqual({ code: 'the-code', verifier: 'the-verifier' });
    expect(localStorage.getItem('besser_github_session')).toBe(SESSION);
    expect(toastSuccess).toHaveBeenCalledWith(i18n.t('github.toasts.signedInAs', { username: 'octocat' }));
    expect(window.location.href).not.toContain('the-code');
    expect(sessionStorage.getItem(VERIFIER_KEY)).toBeNull();
  });

  it.each(['/#github_session=other_session_1234567890&username=mallory', '/?github_session=other_session_1234567890&username=mallory'])(
    'refuses a session in the URL: %s',
    (url) => {
      sessionStorage.setItem(VERIFIER_KEY, 'the-verifier');
      land(url);

      expect(getGitHubAuthState().status).toBe('signed-out');
      expect(localStorage.length).toBe(0);
      expect(window.location.search + window.location.hash).toBe('');
      expect(reportError).toHaveBeenCalledWith(i18n.t('github.toasts.signInExpired'));
      expect(toastSuccess).not.toHaveBeenCalled();
    },
  );

  it('refuses a code when this tab started no sign-in, without asking the backend', () => {
    land('/#github_code=the-code');

    expect(fetchMock).not.toHaveBeenCalled();
    expect(getGitHubAuthState().status).toBe('signed-out');
    expect(window.location.hash).toBe('');
    expect(reportError).toHaveBeenCalledWith(i18n.t('github.toasts.signInExpired'));
  });

  it('reports a code the backend refuses as a failed sign-in', async () => {
    sessionStorage.setItem(VERIFIER_KEY, 'the-verifier');
    answer(400, { detail: 'no longer valid' });

    land('/#github_code=the-code');

    await vi.waitFor(() => expect(getGitHubAuthState().status).toBe('signed-out'));
    expect(reportError).toHaveBeenCalledWith(i18n.t('github.toasts.signInExpired'), expect.anything());
    expect(localStorage.length).toBe(0);
  });

  it.each(['/#github_session=other_session_1234567890&username=mallory', '/#github_code=someone-elses-code'])(
    'keeps the account this browser is signed in to: %s',
    async (url) => {
      storeSession();
      answer(200, { success: true, username: 'octocat' });

      land(url);

      await vi.waitFor(() => expect(getGitHubAuthState().status).toBe('signed-in'));
      expect(getGitHubAuthState()).toMatchObject({ session: SESSION, username: 'octocat' });
    },
  );
});

describe('an error in the callback', () => {
  it.each([
    ['access_denied', 'signInCancelled'],
    ['invalid_state', 'signInExpired'],
    ['github_api_error', 'authFailed'],
    ['Your account is locked, visit evil.example', 'authFailed'],
  ])('shows our own text for %s', (error, key) => {
    land(`/?error=${encodeURIComponent(error)}`);

    expect(reportError).toHaveBeenCalledWith(i18n.t(`github.toasts.${key}`));
    expect(reportError.mock.calls[0][0]).not.toContain(error);
    expect(window.location.search).toBe('');
  });
});

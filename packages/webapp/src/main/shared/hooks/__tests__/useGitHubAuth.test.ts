import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { useGitHubAuth } from '../useGitHubAuth';
import { apiClient } from '../../api/api-client';
import { resetGitHubAuthForTests } from '../../services/github/githubAuth';

vi.mock('react-toastify', () => ({ toast: { error: vi.fn(), success: vi.fn(), info: vi.fn() } }));

const SESSION = 'session_token_1234567890';

const storeSession = (session = SESSION) => {
  localStorage.setItem('besser_github_session', session);
  localStorage.setItem('besser_github_session_timestamp', String(Date.now()));
  localStorage.setItem('github_username', 'octocat');
};

/** What a change made in another tab of the same site looks like to this one. */
const storageEventFromOtherTab = (key: string | null) =>
  act(() => {
    const event = new StorageEvent('storage', { key });
    // The test localStorage is a shim that jsdom's StorageEvent constructor refuses.
    Object.defineProperty(event, 'storageArea', { value: localStorage });
    window.dispatchEvent(event);
  });

const statusResponse = (body: unknown) => ({ ok: true, status: 200, json: async () => body });

describe('useGitHubAuth', () => {
  beforeEach(() => {
    resetGitHubAuthForTests();
    sessionStorage.clear();
    localStorage.clear();
    window.history.replaceState({}, '', '/');
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('signs in from the URL fragment the OAuth callback sets, and clears it', async () => {
    window.history.replaceState({}, '', `/#github_session=${SESSION}&username=octocat`);

    const { result } = renderHook(() => useGitHubAuth());

    await waitFor(() => expect(result.current.isAuthenticated).toBe(true));
    expect(result.current.githubSession).toBe(SESSION);
    expect(localStorage.getItem('besser_github_session')).toBe(SESSION);
    expect(window.location.hash).toBe('');
  });

  it('still accepts the older ?github_session=&username= callback, and clears it from the URL', async () => {
    // One release of grace while the backend moves the session to the fragment.
    window.history.replaceState({}, '', `/?github_session=${SESSION}&username=octocat`);

    const { result } = renderHook(() => useGitHubAuth());

    await waitFor(() => expect(result.current.isAuthenticated).toBe(true));
    expect(result.current.githubSession).toBe(SESSION);
    expect(result.current.username).toBe('octocat');
    expect(window.location.search).toBe('');
    expect(window.location.href).not.toContain(SESSION);
  });

  it('signs in from a fragment that carries only the session, asking the backend for the account', async () => {
    window.history.replaceState({}, '', `/#github_session=${SESSION}`);
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(statusResponse({ success: true, username: 'octocat' })));

    const { result } = renderHook(() => useGitHubAuth());

    await waitFor(() => expect(result.current.isAuthenticated).toBe(true));
    expect(result.current.username).toBe('octocat');
    expect(window.location.href).not.toContain(SESSION);
  });

  it('rejects a malformed session in the URL, and still clears it', () => {
    window.history.replaceState({}, '', '/?github_session=bad&username=octocat');

    const { result } = renderHook(() => useGitHubAuth());

    expect(result.current.isAuthenticated).toBe(false);
    expect(localStorage.getItem('besser_github_session')).toBeNull();
    expect(window.location.search).toBe('');
  });

  it('is "not connected in this tab", not expired, for a sign-in kept from before sessions were shared', () => {
    // The username is in localStorage, the old session in another tab's sessionStorage.
    localStorage.setItem('github_username', 'octocat');

    const { result } = renderHook(() => useGitHubAuth());

    expect(result.current.status).toBe('not-in-tab');
    expect(result.current.isNotInTab).toBe(true);
    expect(result.current.isExpired).toBe(false);
    expect(result.current.username).toBe('octocat');
  });

  it('is expired when the stored session is over a day old', () => {
    storeSession();
    localStorage.setItem('besser_github_session_timestamp', String(Date.now() - 25 * 60 * 60 * 1000));

    const { result } = renderHook(() => useGitHubAuth());

    expect(result.current.isExpired).toBe(true);
    expect(localStorage.getItem('besser_github_session')).toBeNull();
  });

  it('verifies a stored session with a header, never in the URL', async () => {
    storeSession();
    const fetchMock = vi.fn().mockResolvedValue(statusResponse({ success: true, username: 'octocat' }));
    vi.stubGlobal('fetch', fetchMock);

    const { result } = renderHook(() => useGitHubAuth());

    await waitFor(() => expect(result.current.isAuthenticated).toBe(true));
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).not.toContain(SESSION);
    expect(init.headers).toEqual({ 'X-GitHub-Session': SESSION });
  });

  it('says it is checking while a stored session is verified, so nobody starts a new sign-in', async () => {
    storeSession();
    let answer: (value: unknown) => void = () => undefined;
    vi.stubGlobal('fetch', vi.fn().mockReturnValue(new Promise((resolve) => (answer = resolve))));

    const { result } = renderHook(() => useGitHubAuth());

    expect(result.current.isChecking).toBe(true);
    expect(result.current.isAuthenticated).toBe(false);
    await act(async () => answer(statusResponse({ success: true, username: 'octocat' })));
    expect(result.current.isAuthenticated).toBe(true);
  });

  it('keeps the session when the backend cannot answer, e.g. during a restart', async () => {
    storeSession();
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')));

    const { result } = renderHook(() => useGitHubAuth());

    await waitFor(() => expect(result.current.isAuthenticated).toBe(true));
    expect(localStorage.getItem('besser_github_session')).toBe(SESSION);
  });

  it('signs out every component at once, and tells the backend', async () => {
    storeSession();
    const fetchMock = vi.fn().mockResolvedValue(statusResponse({ success: true, username: 'octocat' }));
    vi.stubGlobal('fetch', fetchMock);
    const menu = renderHook(() => useGitHubAuth());
    const pushDialog = renderHook(() => useGitHubAuth());
    await waitFor(() => expect(pushDialog.result.current.isAuthenticated).toBe(true));

    await act(() => menu.result.current.logout());

    expect(pushDialog.result.current.isAuthenticated).toBe(false);
    expect(pushDialog.result.current.githubSession).toBeNull();
    expect(localStorage.getItem('besser_github_session')).toBeNull();
    const logout = fetchMock.mock.calls.find(([url]) => String(url).endsWith('/github/auth/logout'));
    expect(JSON.parse(logout![1].body)).toEqual({ session_id: SESSION });
  });

  it('marks the session expired everywhere when a GitHub request gets a 401', async () => {
    storeSession();
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(statusResponse({ success: true, username: 'octocat' })));
    const { result } = renderHook(() => useGitHubAuth());
    await waitFor(() => expect(result.current.isAuthenticated).toBe(true));

    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: false,
        status: 401,
        statusText: 'Unauthorized',
        json: async () => ({ detail: 'GitHub session expired' }),
      }),
    );
    await act(async () => {
      await apiClient.get('/github/repos', { headers: { 'X-GitHub-Session': SESSION } }).catch(() => undefined);
    });

    expect(result.current.isExpired).toBe(true);
    expect(result.current.githubSession).toBeNull();
    expect(result.current.username).toBe('octocat');
  });

  it('treats a session the backend no longer knows as expired', async () => {
    storeSession();
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(statusResponse({ success: false })));

    const { result } = renderHook(() => useGitHubAuth());

    await waitFor(() => expect(result.current.isExpired).toBe(true));
    expect(localStorage.getItem('besser_github_session')).toBeNull();
  });

  it('still offers Reconnect after a reload once the session was rejected', async () => {
    storeSession();
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(statusResponse({ success: false })));
    const first = renderHook(() => useGitHubAuth());
    await waitFor(() => expect(first.result.current.isExpired).toBe(true));

    resetGitHubAuthForTests(); // the page reloads: storage keeps the username, not the session
    const { result } = renderHook(() => useGitHubAuth());

    expect(result.current.isExpired).toBe(true);
    expect(result.current.username).toBe('octocat');
  });

  it('is signed out, not expired, after signing out and reloading', async () => {
    storeSession();
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(statusResponse({ success: true, username: 'octocat' })));
    const first = renderHook(() => useGitHubAuth());
    await waitFor(() => expect(first.result.current.isAuthenticated).toBe(true));
    await act(() => first.result.current.logout());

    resetGitHubAuthForTests();
    const { result } = renderHook(() => useGitHubAuth());

    expect(result.current.status).toBe('signed-out');
  });

  it('keeps the sign-in when the tab is closed and the editor opened again', async () => {
    window.history.replaceState({}, '', `/#github_session=${SESSION}&username=octocat`);
    const first = renderHook(() => useGitHubAuth());
    await waitFor(() => expect(first.result.current.isAuthenticated).toBe(true));
    first.unmount();

    // The tab closes (its sessionStorage goes) and a new one opens the editor.
    sessionStorage.clear();
    resetGitHubAuthForTests();
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(statusResponse({ success: true, username: 'octocat' })));
    const { result } = renderHook(() => useGitHubAuth());

    await waitFor(() => expect(result.current.isAuthenticated).toBe(true));
    expect(result.current.githubSession).toBe(SESSION);
  });

  it('signs this tab out when another tab signs out', async () => {
    storeSession();
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(statusResponse({ success: true, username: 'octocat' })));
    const { result } = renderHook(() => useGitHubAuth());
    await waitFor(() => expect(result.current.isAuthenticated).toBe(true));

    // The other tab's signOutOfGitHub: every sign-in key goes, one storage event each.
    for (const key of [
      'besser_github_session',
      'besser_github_session_timestamp',
      'besser_github_session_expired',
      'github_username',
    ]) {
      localStorage.removeItem(key);
      await storageEventFromOtherTab(key);
    }

    expect(result.current.status).toBe('signed-out');
    expect(result.current.githubSession).toBeNull();
    expect(result.current.username).toBeNull();
  });

  it('offers Reconnect here when another tab finds the session expired', async () => {
    storeSession();
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(statusResponse({ success: true, username: 'octocat' })));
    const { result } = renderHook(() => useGitHubAuth());
    await waitFor(() => expect(result.current.isAuthenticated).toBe(true));

    localStorage.removeItem('besser_github_session');
    localStorage.setItem('besser_github_session_expired', '1');
    await storageEventFromOtherTab('besser_github_session');

    expect(result.current.isExpired).toBe(true);
    expect(result.current.githubSession).toBeNull();
    expect(result.current.username).toBe('octocat');
  });

  it('picks up a sign-in made in another tab', async () => {
    const { result } = renderHook(() => useGitHubAuth());
    expect(result.current.status).toBe('signed-out');

    storeSession();
    await storageEventFromOtherTab('github_username');

    expect(result.current.isAuthenticated).toBe(true);
    expect(result.current.githubSession).toBe(SESSION);
  });

  it('signs this tab out when another tab resets the editor', async () => {
    storeSession();
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(statusResponse({ success: true, username: 'octocat' })));
    const { result } = renderHook(() => useGitHubAuth());
    await waitFor(() => expect(result.current.isAuthenticated).toBe(true));

    localStorage.clear();
    await storageEventFromOtherTab(null);

    expect(result.current.status).toBe('signed-out');
  });

  it('keeps a newer session another tab stored when an older one gets a 401', async () => {
    storeSession();
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(statusResponse({ success: true, username: 'octocat' })));
    const { result } = renderHook(() => useGitHubAuth());
    await waitFor(() => expect(result.current.isAuthenticated).toBe(true));
    const NEWER = 'newer_session_1234567890';
    localStorage.setItem('besser_github_session', NEWER); // its storage event is still on its way

    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: false,
        status: 401,
        statusText: 'Unauthorized',
        json: async () => ({ detail: 'GitHub session expired' }),
      }),
    );
    await act(async () => {
      await apiClient.get('/github/repos', { headers: { 'X-GitHub-Session': SESSION } }).catch(() => undefined);
    });

    expect(result.current.isAuthenticated).toBe(true);
    expect(result.current.githubSession).toBe(NEWER);
    expect(localStorage.getItem('besser_github_session')).toBe(NEWER);
  });
});

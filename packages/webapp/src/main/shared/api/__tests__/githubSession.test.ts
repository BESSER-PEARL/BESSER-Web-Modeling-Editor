/**
 * The generation routes that can use the server's AI key: a signed-in user's requests carry `X-GitHub-Session`,
 * a signed-out user's are the same as before, and a session the backend refuses is marked expired.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BACKEND_URL } from '../../constants/constant';
import {
  getGitHubAuthState,
  resetGitHubAuthForTests,
  signOutOfGitHub,
  startGitHubAuth,
} from '../../services/github/githubAuth';
import { readGitHubSession, writeGitHubSession, writeGitHubUsername } from '../../services/storage/githubStorage';
import { transformAgentModelJson } from '../conversion';
import { generateFromDiagram, generateFromProject, generateGuiAudio, personalizeGuiPage } from '../generation';
import { generateFromProjectWithTrace, generateWithTrace } from '../traceability';

const SESSION = 'session-0123456789';
const DIAGRAM = { title: 'T', model: { type: 'ClassDiagram' } };
const JSON_ONLY = { 'Content-Type': 'application/json' };
const JSON_ANY = { ...JSON_ONLY, Accept: 'application/json, text/plain, */*' };

const ROUTES: Array<[route: string, headers: Record<string, string>, send: () => Promise<unknown>]> = [
  ['/generate-output', JSON_ANY, () => generateFromDiagram(DIAGRAM, 1000)],
  ['/generate-output-from-project', JSON_ANY, () => generateFromProject({ id: 'p' }, 1000)],
  ['/traceability/generate-output', JSON_ONLY, () => generateWithTrace({ ...DIAGRAM, id: 'd', actorName: '' })],
  ['/traceability/generate-output-from-project', JSON_ONLY, () => generateFromProjectWithTrace({ id: 'p' }, '')],
  ['/personalize-gui-page', JSON_ONLY, () => personalizeGuiPage({})],
  ['/generate-gui-audio', JSON_ONLY, () => generateGuiAudio({})],
  ['/transform-agent-model-json', JSON_ONLY, () => transformAgentModelJson(DIAGRAM)],
];

const fetchMock = vi.fn();
/** What the sign-in check after a page load answers; a promise that never settles keeps it running. */
let authStatus: () => Promise<Response>;
/** What the generation route answers. */
let answer: () => Response;

const sentTo = (route: string): RequestInit =>
  fetchMock.mock.calls.find(([url]) => url === `${BACKEND_URL}${route}`)![1] as RequestInit;

const signIn = () => {
  writeGitHubSession(SESSION);
  writeGitHubUsername('octocat');
  startGitHubAuth();
};
const signedIn = async () => {
  signIn();
  await vi.waitFor(() => expect(getGitHubAuthState().status).toBe('signed-in'));
};

beforeEach(() => {
  authStatus = async () => new Response(JSON.stringify({ success: true, username: 'octocat' }));
  answer = () => new Response('{}');
  fetchMock.mockReset();
  fetchMock.mockImplementation(async (url: string) => (url.endsWith('/github/auth/status') ? authStatus() : answer()));
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => {
  resetGitHubAuthForTests();
  localStorage.clear();
  sessionStorage.clear();
  vi.unstubAllGlobals();
});

describe.each(ROUTES)('%s', (route, headers, send) => {
  it('carries the session of a signed-in user', async () => {
    await signedIn();
    await send();
    expect(sentTo(route).headers).toEqual({ ...headers, 'X-GitHub-Session': SESSION });
  });

  it('carries the session while it is still being verified after a page load', async () => {
    authStatus = () => new Promise(() => undefined);
    signIn();
    expect(getGitHubAuthState().status).toBe('checking');
    await send();
    expect(sentTo(route).headers).toEqual({ ...headers, 'X-GitHub-Session': SESSION });
  });

  it('is unchanged for a signed-out user, also after signing out', async () => {
    await send();
    expect(sentTo(route).headers).toEqual(headers);

    await signedIn();
    await signOutOfGitHub();
    fetchMock.mockClear();
    await send();
    expect(sentTo(route).headers).toEqual(headers);
  });

  it('marks a session the backend refuses as expired and stops sending it', async () => {
    await signedIn();
    answer = () => new Response('{"detail":"GitHub session expired."}', { status: 401 });
    await expect(send()).rejects.toMatchObject({ name: 'ApiError', status: 401, detail: 'GitHub session expired.' });
    expect(getGitHubAuthState()).toMatchObject({ status: 'expired', session: null, username: 'octocat' });
    expect(readGitHubSession()).toBeNull();

    answer = () => new Response('{}');
    fetchMock.mockClear();
    await send();
    expect(sentTo(route).headers).toEqual(headers);
  });

  it('leaves the sign-in alone when a signed-out request gets a 401', async () => {
    startGitHubAuth();
    answer = () => new Response('{"detail":"Sign in with GitHub."}', { status: 401 });
    await expect(send()).rejects.toMatchObject({ status: 401 });
    expect(getGitHubAuthState().status).toBe('signed-out');
  });
});

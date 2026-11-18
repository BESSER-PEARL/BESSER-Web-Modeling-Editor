import { describe, expect, it } from 'vitest';

import {
  githubLoginUrl,
  isAllowedAuthPage,
  LOCAL_OAUTH_RETURN_URL,
  localOAuthEnv,
  parseCallbackUrl,
  resolveOAuthApp,
  signInAvailability,
} from '../src/github/githubAuthFlow';

const SESSION = 'abcDEF0123456789_-xyz';

describe('GitHub sign-in in the desktop app', () => {
  it('starts at the backend login', () => {
    expect(githubLoginUrl('https://editor.besser-pearl.org/besser_api')).toBe(
      'https://editor.besser-pearl.org/besser_api/github/auth/login',
    );
    expect(githubLoginUrl('http://127.0.0.1:19000/besser_api/')).toBe('http://127.0.0.1:19000/besser_api/github/auth/login');
  });

  it('reads the session from the redirect the hosted callback sends to the web editor', () => {
    expect(parseCallbackUrl(`https://editor.besser-pearl.org#github_session=${SESSION}&username=octo-cat`)).toEqual({
      status: 'signed-in',
      session: SESSION,
      username: 'octo-cat',
    });
    expect(parseCallbackUrl(`${LOCAL_OAUTH_RETURN_URL}#github_session=${SESSION}`)).toEqual({
      status: 'signed-in',
      session: SESSION,
    });
  });

  it('reads the error of a failed or denied sign-in', () => {
    expect(parseCallbackUrl('https://editor.besser-pearl.org/?error=invalid_state')).toEqual({
      status: 'error',
      error: 'invalid_state',
    });
    // GitHub sends a denial to the callback, which would answer 422 without a code: caught there.
    expect(
      parseCallbackUrl('https://editor.besser-pearl.org/besser_api/github/auth/callback?error=access_denied&state=x'),
    ).toEqual({ status: 'error', error: 'access_denied' });
    expect(parseCallbackUrl('https://editor.besser-pearl.org/?error=%3Cscript%3E')).toEqual({
      status: 'error',
      error: 'oauth_error',
    });
  });

  it('rejects a malformed session or username, and ignores every other page', () => {
    expect(parseCallbackUrl('https://x.org#github_session=short')).toEqual({ status: 'error', error: 'invalid_callback' });
    expect(parseCallbackUrl(`https://x.org#github_session=${SESSION}&username=-bad-`)).toEqual({
      status: 'error',
      error: 'invalid_callback',
    });
    expect(parseCallbackUrl('https://github.com/login/oauth/authorize?client_id=x&state=y')).toBeNull();
    expect(parseCallbackUrl('https://github.com/login?error=whatever')).toBeNull();
    expect(parseCallbackUrl('https://editor.besser-pearl.org/besser_api/github/auth/callback?code=c&state=s')).toBeNull();
    expect(parseCallbackUrl('not a url')).toBeNull();
  });

  it('lets the auth window load the backend and https pages only', () => {
    const backend = 'http://127.0.0.1:19000/besser_api';
    expect(isAllowedAuthPage('http://127.0.0.1:19000/besser_api/github/auth/callback?code=1', backend)).toBe(true);
    expect(isAllowedAuthPage('https://github.com/login', backend)).toBe(true);
    expect(isAllowedAuthPage('http://127.0.0.1:8080/', backend)).toBe(false);
    expect(isAllowedAuthPage('file:///etc/passwd', backend)).toBe(false);
    expect(isAllowedAuthPage('app://besser/', backend)).toBe(false);
    expect(isAllowedAuthPage('javascript:alert(1)', backend)).toBe(false);
  });

  it('gives the local backend an OAuth app only when the build has one', () => {
    const env = { BESSER_DESKTOP_GITHUB_CLIENT_ID: 'id', BESSER_DESKTOP_GITHUB_CLIENT_SECRET: 'secret' };
    expect(resolveOAuthApp(null, env, false)).toEqual({ clientId: 'id', clientSecret: 'secret' });
    // A packaged app reads only what was baked in at build time.
    expect(resolveOAuthApp(null, env, true)).toBeNull();
    expect(resolveOAuthApp({ clientId: 'b', clientSecret: 's' }, {}, true)).toEqual({ clientId: 'b', clientSecret: 's' });
    expect(resolveOAuthApp({ clientId: 'b' }, {}, true)).toBeNull();

    expect(localOAuthEnv(null, 19000)).toEqual({});
    expect(localOAuthEnv({ clientId: 'id', clientSecret: 's' }, 19001)).toEqual({
      GITHUB_CLIENT_ID: 'id',
      GITHUB_CLIENT_SECRET: 's',
      GITHUB_REDIRECT_URI: 'http://127.0.0.1:19001/besser_api/github/auth/callback',
      DEPLOYMENT_URL: LOCAL_OAUTH_RETURN_URL,
    });
  });

  it('says when the active backend cannot sign in', () => {
    expect(signInAvailability('hosted', false)).toEqual({ ok: true });
    expect(signInAvailability('custom', false)).toEqual({ ok: true });
    expect(signInAvailability('local', true)).toEqual({ ok: true });
    expect(signInAvailability('local', false)).toEqual({ ok: false, reason: 'local-backend-without-oauth-app' });
  });
});

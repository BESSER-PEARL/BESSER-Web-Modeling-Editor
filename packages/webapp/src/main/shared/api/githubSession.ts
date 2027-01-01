import { getGitHubAuthState } from '../services/github/githubAuth';
import type { ApiRequestOptions } from './api-client';

/**
 * `options` plus the `X-GitHub-Session` header of a signed-in user, for the backend routes that take the session
 * when there is one but work without it. Signed out, `options` come back unchanged. A stored session still being
 * verified after a page load is sent too: a backend that no longer knows it answers 401, which marks it expired.
 * Only for `apiClient` calls: those always go to the BESSER backend.
 */
export function withGitHubSession(options: ApiRequestOptions): ApiRequestOptions {
  const { session } = getGitHubAuthState();
  return session ? { ...options, headers: { ...options.headers, 'X-GitHub-Session': session } } : options;
}

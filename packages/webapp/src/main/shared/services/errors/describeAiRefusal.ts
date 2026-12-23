import i18n from '../../i18n';
import { ApiError } from '../../api/api-client';
import { getGitHubAuthState } from '../github/githubAuth';

/** The server setting its 403 names. */
const ALLOW_ANONYMOUS_SETTING = 'BESSER_SERVER_AI_ALLOW_ANONYMOUS';

/**
 * Why the backend refused a request that would use the server's AI key, in the user's language: no valid GitHub
 * session (401), a server where nobody can sign in (403), too much content (413) or too many requests (429).
 * `undefined` for any other error, which the caller describes itself. None of the features on these routes takes
 * the user's own key, so signing in is the only way past a 401.
 */
export function describeAiRefusal(error: unknown): string | undefined {
  if (!(error instanceof ApiError)) return undefined;
  switch (error.status) {
    case 401: {
      // A refused session is already marked expired here (GITHUB_SESSION_REJECTED_EVENT).
      const { status } = getGitHubAuthState();
      const neverSignedIn = status === 'signed-out' || status === 'not-in-tab';
      return i18n.t(neverSignedIn ? 'errors.aiRequest.signIn' : 'errors.aiRequest.sessionExpired');
    }
    case 403:
      // A 403 of a proxy or another feature does not name the setting.
      return error.detail?.includes(ALLOW_ANONYMOUS_SETTING)
        ? i18n.t('errors.aiRequest.signInNotSetUp', { setting: ALLOW_ANONYMOUS_SETTING })
        : undefined;
    case 413:
      return i18n.t('errors.aiRequest.tooLarge');
    case 429:
      return i18n.t('errors.aiRequest.rateLimited');
    default:
      return undefined;
  }
}

import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../../../api/api-client';
import i18n from '../../../i18n';
import {
  markGitHubSessionExpired,
  resetGitHubAuthForTests,
  signInToGitHubForTests,
} from '../../github/githubAuth';
import { describeAiRefusal } from '../describeAiRefusal';

vi.mock('react-toastify', () => ({ toast: { error: vi.fn(), success: vi.fn() } }));

const refusal = (status: number) => new ApiError(status, 'server text', 'server text');

describe('describeAiRefusal', () => {
  afterEach(async () => {
    resetGitHubAuthForTests();
    localStorage.clear();
    await i18n.changeLanguage('en');
  });

  it('asks a signed-out user to sign in on a 401', () => {
    expect(describeAiRefusal(refusal(401))).toMatch(/Sign in to GitHub to use it/);
  });

  it('says the session expired on a 401 to a user who was signed in', () => {
    signInToGitHubForTests('session-0123456789');
    markGitHubSessionExpired();
    expect(describeAiRefusal(refusal(401))).toMatch(/GitHub session expired/);
  });

  it('explains too much content (413) and too many requests (429)', () => {
    expect(describeAiRefusal(refusal(413))).toMatch(/too large/);
    expect(describeAiRefusal(refusal(429))).toMatch(/limit for AI requests/);
  });

  it("uses the user's language", async () => {
    await i18n.changeLanguage('fr');
    expect(describeAiRefusal(refusal(401))).toMatch(/Connectez-vous à GitHub/);
  });

  it('leaves every other error to the caller', () => {
    for (const status of [400, 404, 409, 422, 500, 502]) expect(describeAiRefusal(refusal(status))).toBeUndefined();
    expect(describeAiRefusal(new DOMException('slow', 'TimeoutError'))).toBeUndefined();
    expect(describeAiRefusal(new Error('boom'))).toBeUndefined();
  });
});

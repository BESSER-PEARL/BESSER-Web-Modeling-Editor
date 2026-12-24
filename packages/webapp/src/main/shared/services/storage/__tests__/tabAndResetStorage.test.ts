import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { claimChunkReload, readDemoToken, readPilotParticipant, writeDemoToken, writePilotParticipant } from '../tabStorage';
import { clearAppLocalStorage } from '../resetStorage';
import {
  legacyUnprefixedLocalStorageKeys,
  localStorageAssistantRateLimiterState,
  localStorageGitHubUsername,
  localStorageProjectsList,
  sessionStorageChunkReloaded,
  sessionStorageDemoToken,
  sessionStoragePilotParticipant,
} from '../../../constants/constant';

beforeEach(() => {
  sessionStorage.clear();
  localStorage.clear();
});
afterEach(() => vi.restoreAllMocks());

describe('tab storage', () => {
  it('round-trips the demo token and study label', () => {
    writeDemoToken('demo-token-123');
    writePilotParticipant('P1');
    expect(sessionStorage.getItem(sessionStorageDemoToken)).toBe('demo-token-123');
    expect(sessionStorage.getItem(sessionStoragePilotParticipant)).toBe('P1');
    expect(readDemoToken()).toBe('demo-token-123');
    expect(readPilotParticipant()).toBe('P1');
  });

  it('allows one chunk reload per build', () => {
    expect(claimChunkReload('/assets/index-A.js')).toBe(true);
    expect(sessionStorage.getItem(sessionStorageChunkReloaded)).toBe('/assets/index-A.js');
    expect(claimChunkReload('/assets/index-A.js')).toBe(false);
  });

  it('allows a tab kept open over a second deploy to reload again', () => {
    expect(claimChunkReload('/assets/index-A.js')).toBe(true);
    expect(claimChunkReload('/assets/index-B.js')).toBe(true);
    expect(claimChunkReload('/assets/index-B.js')).toBe(false);
  });

  it('still allows the reload when storage fails', () => {
    vi.spyOn(sessionStorage, 'getItem').mockImplementation(() => {
      throw new Error('private mode');
    });
    expect(claimChunkReload('/assets/index-A.js')).toBe(true);
  });
});

describe('clearAppLocalStorage', () => {
  it('removes besser_ and legacy keys and keeps everything else', () => {
    localStorage.setItem(localStorageProjectsList, '["p1"]');
    localStorage.setItem('besser_project_p1', '{}');
    localStorage.setItem('agentConfig', '{}');
    localStorage.setItem('github_username', 'octocat');
    localStorage.setItem('umlAgentRateLimiterState', '{}');
    localStorage.setItem('besser-standalone-settings', '{}');
    localStorage.setItem('unrelated', 'x');

    clearAppLocalStorage();

    expect(localStorage.length).toBe(2);
    expect(localStorage.getItem('besser-standalone-settings')).toBe('{}');
    expect(localStorage.getItem('unrelated')).toBe('x');
  });

  it('clears the live rate limiter state and GitHub username on purpose', () => {
    // Both keys are in the legacy list, which the v2 migration also removes.
    expect(legacyUnprefixedLocalStorageKeys).toEqual(
      expect.arrayContaining([localStorageAssistantRateLimiterState, localStorageGitHubUsername]),
    );
    localStorage.setItem(localStorageAssistantRateLimiterState, '{"requestHistory":[],"lastRequestTime":1}');
    localStorage.setItem(localStorageGitHubUsername, 'octocat');

    clearAppLocalStorage();

    expect(localStorage.getItem(localStorageAssistantRateLimiterState)).toBeNull();
    expect(localStorage.getItem(localStorageGitHubUsername)).toBeNull();
  });
});

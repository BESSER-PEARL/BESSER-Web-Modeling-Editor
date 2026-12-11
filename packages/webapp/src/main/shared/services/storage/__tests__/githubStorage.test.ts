import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  clearBumlImportIntent,
  clearContinueFromGithubIntent,
  readBumlImportIntent,
  writeBumlImportIntent,
  clearGitHubSession,
  clearSpecDrivenPushIntent,
  expireGitHubSession,
  forgetGitHubSignIn,
  isGitHubSessionExpired,
  readContinueFromGithubIntent,
  readGitHubSession,
  readGitHubSessionTimestamp,
  readGitHubUsername,
  readSpecDrivenPushIntent,
  writeContinueFromGithubIntent,
  writeGitHubSession,
  writeGitHubUsername,
  writeSpecDrivenPushIntent,
} from '../githubStorage';
import {
  localStorageGitHubSession,
  localStorageGitHubSessionExpired,
  localStorageGitHubSessionTimestamp,
  localStorageGitHubUsername,
  sessionStorageBumlImportIntent,
  sessionStorageContinueFromGithubIntent,
  sessionStorageSpecDrivenPushIntent,
} from '../../../constants/constant';

beforeEach(() => {
  sessionStorage.clear();
  localStorage.clear();
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe('sign-in', () => {
  it('stores a session for the browser, not the tab, with its timestamp and clears an earlier expiry', () => {
    vi.useFakeTimers();
    vi.setSystemTime(1_700_000_000_000);
    localStorage.setItem(localStorageGitHubSessionExpired, '1');

    writeGitHubSession('session-abcdef');

    expect(localStorage.getItem(localStorageGitHubSession)).toBe('session-abcdef');
    expect(localStorage.getItem(localStorageGitHubSessionTimestamp)).toBe('1700000000000');
    expect(isGitHubSessionExpired()).toBe(false);
    expect(readGitHubSession()).toBe('session-abcdef');
    expect(readGitHubSessionTimestamp()).toBe(1_700_000_000_000);
  });

  it('reads a missing timestamp as 0', () => {
    expect(readGitHubSessionTimestamp()).toBe(0);
  });

  it('expires the session but keeps the username', () => {
    writeGitHubSession('session-abcdef');
    writeGitHubUsername('octocat');

    expireGitHubSession();

    expect(readGitHubSession()).toBeNull();
    expect(localStorage.getItem(localStorageGitHubSessionTimestamp)).toBeNull();
    expect(isGitHubSessionExpired()).toBe(true);
    expect(localStorage.getItem(localStorageGitHubUsername)).toBe('octocat');
    expect(readGitHubUsername()).toBe('octocat');
  });

  it('clearGitHubSession leaves the expiry mark alone', () => {
    expireGitHubSession();
    writeGitHubSession('session-abcdef');
    localStorage.setItem(localStorageGitHubSessionExpired, '1');
    clearGitHubSession();
    expect(readGitHubSession()).toBeNull();
    expect(isGitHubSessionExpired()).toBe(true);
  });

  it('forgets everything on sign-out', () => {
    writeGitHubSession('session-abcdef');
    writeGitHubUsername('octocat');
    localStorage.setItem(localStorageGitHubSessionExpired, '1');

    forgetGitHubSignIn();

    expect(readGitHubSession()).toBeNull();
    expect(isGitHubSessionExpired()).toBe(false);
    expect(readGitHubUsername()).toBeNull();
  });
});

describe('Continue from GitHub intent', () => {
  it('defaults to the repo-picker marker and round-trips a resume point', () => {
    expect(readContinueFromGithubIntent()).toBeNull();
    writeContinueFromGithubIntent();
    expect(sessionStorage.getItem(sessionStorageContinueFromGithubIntent)).toBe('1');
    writeContinueFromGithubIntent('{"step":"welcome"}');
    expect(readContinueFromGithubIntent()).toBe('{"step":"welcome"}');
    clearContinueFromGithubIntent();
    expect(readContinueFromGithubIntent()).toBeNull();
  });

  it('never throws when sessionStorage does', () => {
    vi.spyOn(sessionStorage, 'getItem').mockImplementation(() => {
      throw new Error('denied');
    });
    vi.spyOn(sessionStorage, 'setItem').mockImplementation(() => {
      throw new Error('denied');
    });
    vi.spyOn(sessionStorage, 'removeItem').mockImplementation(() => {
      throw new Error('denied');
    });
    expect(readContinueFromGithubIntent()).toBeNull();
    expect(() => writeContinueFromGithubIntent()).not.toThrow();
    expect(() => clearContinueFromGithubIntent()).not.toThrow();
    expect(readSpecDrivenPushIntent()).toBeNull();
    expect(() => writeSpecDrivenPushIntent({ runId: 'r', projectId: 'p' })).not.toThrow();
    expect(() => clearSpecDrivenPushIntent()).not.toThrow();
    expect(readBumlImportIntent()).toBeNull();
    expect(() => writeBumlImportIntent('https://github.com/a/b/blob/main/m.py')).not.toThrow();
    expect(() => clearBumlImportIntent()).not.toThrow();
  });
});

describe('?buml= import intent', () => {
  it('keeps the link in sessionStorage through the sign-in redirect', () => {
    const link = 'https://github.com/ana/shop/blob/feat/x/buml/domain_model.py';
    expect(readBumlImportIntent()).toBeNull();
    writeBumlImportIntent(link);
    expect(sessionStorage.getItem(sessionStorageBumlImportIntent)).toBe(link);
    expect(localStorage.length).toBe(0);
    expect(readBumlImportIntent()).toBe(link);
    clearBumlImportIntent();
    expect(readBumlImportIntent()).toBeNull();
  });
});

describe('Spec-Driven push intent', () => {
  it('round-trips the run and project as JSON', () => {
    writeSpecDrivenPushIntent({ runId: 'run-1', projectId: 'project-1' });
    expect(JSON.parse(sessionStorage.getItem(sessionStorageSpecDrivenPushIntent) ?? '')).toEqual({
      runId: 'run-1',
      projectId: 'project-1',
    });
    expect(readSpecDrivenPushIntent()).toEqual({ runId: 'run-1', projectId: 'project-1' });
    clearSpecDrivenPushIntent();
    expect(readSpecDrivenPushIntent()).toBeNull();
  });

  it('reads a corrupted value as no intent', () => {
    sessionStorage.setItem(sessionStorageSpecDrivenPushIntent, '{not json');
    expect(readSpecDrivenPushIntent()).toBeNull();
  });
});

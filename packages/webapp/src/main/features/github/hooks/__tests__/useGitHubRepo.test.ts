/** A deploy sends the commits it starts from, and one GitHub could not merge is no success. */
import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const deployToGitHub = vi.hoisted(() => vi.fn());
const toast = vi.hoisted(() => ({ success: vi.fn(), warn: vi.fn(), error: vi.fn(), warning: vi.fn() }));
const reportError = vi.hoisted(() => vi.fn());
vi.mock('../../../../shared/api/github', () => ({ deployToGitHub }));
vi.mock('react-toastify', () => ({ toast }));
vi.mock('../../../../shared/services/errors/reportError', () => ({ reportError }));

import { createDefaultProject } from '../../../../shared/types/project';
import { useGitHubRepo } from '../useGitHubRepo';

const deploy = async (answer: Record<string, unknown>, options = {}) => {
  deployToGitHub.mockResolvedValue({
    success: true, status: 'pushed', branch: 'main', conflict_branch: null, commit_sha: 'c1', own_commit_sha: 'c1',
    warnings: [], repo_url: '', repo_name: 'r', owner: 'o', files_uploaded: 1, message: '', deployment_urls: {},
    is_first_deploy: false, deployment_type: 'webapp', ...answer,
  });
  const { result } = renderHook(() => useGitHubRepo());
  let outcome: unknown;
  await act(async () => {
    outcome = await result.current.createRepo(createDefaultProject('P', '', ''), {
      repoName: 'r', description: '', isPrivate: true, githubSession: 'session', useExisting: true, ...options,
    });
  });
  return outcome;
};

beforeEach(() => vi.clearAllMocks());

describe('useGitHubRepo', () => {
  it('sends the commits the deploy starts from', async () => {
    await deploy({}, { baseCommitSha: 'saved', deployCommitShas: ['pending', 'landed'] });
    expect(deployToGitHub.mock.calls[0][1].deploy_config).toMatchObject({
      base_commit_sha: 'saved', deploy_commit_shas: ['pending', 'landed'],
    });
  });

  it('shows neither a success nor an error for a deploy left on its own branch', async () => {
    const outcome = await deploy({ success: false, status: 'conflict', conflict_branch: 'besser/update-1' });
    expect(outcome).toMatchObject({ success: false, status: 'conflict', conflict_branch: 'besser/update-1' });
    expect(toast.success).not.toHaveBeenCalled();
    expect(reportError).not.toHaveBeenCalled();
  });

  it('shows the warnings of the push', async () => {
    await deploy({ status: 'merged', warnings: ['One diagram was left out.'] });
    expect(toast.warn).toHaveBeenCalledWith('One diagram was left out.');
  });
});

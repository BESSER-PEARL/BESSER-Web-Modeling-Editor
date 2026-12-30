/**
 * The deploy analytics events carry no repository name, owner or URL: the
 * privacy policy promises no project names and no personal identity. A failed
 * deploy says where it failed and how (stage, HTTP status), never the message.
 */
import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { BesserProject } from '../../../../shared/types/project';
import { ApiError } from '../../../../shared/api/api-client';
import { getProjectGitHubLink, setProjectGitHubLink } from '../../../../shared/services/storage/projectGitHubLink';

const captureEvent = vi.hoisted(() => vi.fn());
const account = vi.hoisted(() => ({ current: 'JDoe' }));
const deployToRender = vi.hoisted(() => vi.fn());
const buildPersonalizationMapping = vi.hoisted(() => vi.fn(() => [] as unknown[]));
const reportError = vi.hoisted(() => vi.fn());
const createPullRequest = vi.hoisted(() => vi.fn());
const shownResult = vi.hoisted(() => ({ current: null as unknown }));
const hasPersonalizationVariants = vi.hoisted(() => vi.fn(() => false));

vi.mock('../../../../shared/services/analytics/lazy-analytics', () => ({ captureEvent }));
vi.mock('../../../../shared/hooks/useGitHubAuth', () => ({
  useGitHubAuth: () => ({ isAuthenticated: true, githubSession: 'session', username: account.current }),
}));
vi.mock('../../../../features/deploy/hooks/useRenderDeploy', () => ({
  useRenderDeploy: () => ({ deployToRender, isDeploying: false, deploymentResult: shownResult.current }),
}));
vi.mock('../../../../shared/api/github', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../../shared/api/github')>()),
  createPullRequest,
}));
vi.mock('../../../../features/deploy/utils/restoreBaseAgentModels', () => ({
  restoreBaseAgentModels: (project: unknown) => project,
  stripAgentConfigToSystem: (project: unknown) => project,
}));
vi.mock('../../../../features/deploy/utils/agentPersonalizationPayload', () => ({
  buildPersonalizationMapping,
  hasPersonalizationVariants,
}));

vi.mock('../../../../shared/services/errors/reportError', () => ({ reportError }));

import { useDeployment } from '../useDeployment';

const project = {
  id: 'p1',
  name: 'Hospital-Acme',
  currentDiagramType: 'ClassDiagram',
  diagrams: { ClassDiagram: [], GUINoCodeDiagram: [], AgentDiagram: [] },
} as unknown as BesserProject;

async function publish(repoName = 'hospital-acme') {
  const { result } = renderHook(() => useDeployment({ currentProject: project, isDeploymentAvailable: true }));
  act(() => result.current.setGithubRepoName(repoName));
  await act(() => result.current.handlePublishToRender());
  // Only the deploy events (reportError adds its own error_shown).
  return (captureEvent.mock.calls as [string, Record<string, unknown>][]).filter(([event]) =>
    event.startsWith('render_deploy_'),
  );
}

beforeEach(() => {
  account.current = 'JDoe';
  window.localStorage.clear();
  captureEvent.mockClear();
  deployToRender.mockReset();
  buildPersonalizationMapping.mockReset();
  buildPersonalizationMapping.mockReturnValue([]);
  reportError.mockReset();
  createPullRequest.mockReset();
  shownResult.current = null;
  hasPersonalizationVariants.mockReturnValue(false);
});

describe('useDeployment analytics', () => {
  it('reports the start, then a success with no repo name, owner or URL', async () => {
    deployToRender.mockResolvedValue({
      success: true,
      repo_url: 'https://github.com/jdoe/hospital-acme',
      repo_name: 'hospital-acme',
      owner: 'jdoe',
      files_uploaded: 12,
    });
    const calls = await publish();
    expect(calls.map(([event]) => event)).toEqual(['render_deploy_started', 'render_deploy_success']);
    expect(calls[0][1]).toEqual({
      deployment_target: 'webapp',
      is_private: true,
      is_redeployment: false,
      personalization: false,
    });
    expect(calls[1][1]).toEqual({
      deployment_status: 'success',
      is_private: true,
      files_uploaded: 12,
      is_redeployment: false,
      diagram_type: 'ClassDiagram',
      deployment_target: 'webapp',
      duration_ms: expect.any(Number),
    });
  });

  it('a failure carries the stage and HTTP status, never the message or repo name', async () => {
    deployToRender.mockResolvedValue({
      success: false,
      stage: 'github',
      error: new ApiError(403, 'Repository hospital-acme is not yours', 'jdoe/hospital-acme'),
    });
    const calls = await publish();
    const [event, properties] = calls[calls.length - 1];
    expect(event).toBe('render_deploy_failure');
    expect(properties).toEqual({
      deployment_status: 'failed',
      is_private: true,
      diagram_type: 'ClassDiagram',
      deployment_target: 'webapp',
      stage: 'github',
      duration_ms: expect.any(Number),
      error_type: 'ApiError',
      http_status: 403,
      network_error: false,
    });
    expect(JSON.stringify(calls)).not.toMatch(/hospital|jdoe/i);
  });

  it('reports a deploy blocked before it starts', async () => {
    const calls = await publish('   ');
    expect(calls).toEqual([['render_deploy_blocked', { reason: 'invalid_input' }]]);
    expect(deployToRender).not.toHaveBeenCalled();
  });
});

describe('useDeployment personalization', () => {
  it('shows the user why the personalization payload could not be built instead of failing silently', async () => {
    // Two boxes merged into one object set a field to different values: the
    // builder throws, and the Deploy button must not just do nothing.
    const failure = new Error('Personalization field "gui.presentation.size" is set to different values on multiple boxes.');
    buildPersonalizationMapping.mockImplementation(() => {
      throw failure;
    });
    hasPersonalizationVariants.mockReturnValue(true);
    const { result } = renderHook(() => useDeployment({ currentProject: project, isDeploymentAvailable: true }));
    act(() => {
      result.current.handleDeploymentTargetChange('agent');
      result.current.setIncludePersonalization(true);
      result.current.setGithubRepoName('gym-agent');
    });
    await expect(act(() => result.current.handlePublishToRender())).resolves.not.toThrow();
    expect(reportError).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({ error: failure }));
    expect(deployToRender).not.toHaveBeenCalled();
    const blocked = (captureEvent.mock.calls as [string, Record<string, unknown>][]).filter(([e]) => e === 'render_deploy_blocked');
    expect(blocked).toEqual([['render_deploy_blocked', { reason: 'invalid_input' }]]);
  });
});

// BESSER #820: Save on GitHub records the repo only in the project's link, and
// the classic deploy proposed the same name as a new repo: GitHub refused it.
describe('useDeployment repository of a project saved on GitHub', () => {
  const openAndPublish = async () => {
    deployToRender.mockResolvedValue({ success: true, repo_name: 'hospital-acme', owner: 'jdoe', files_uploaded: 1 });
    const { result } = renderHook(() => useDeployment({ currentProject: project, isDeploymentAvailable: true }));
    act(() => result.current.handleDeploymentTargetChange('webapp'));
    await act(() => result.current.handlePublishToRender());
    return deployToRender.mock.calls[0][1];
  };

  it("deploys into the project's own linked repository instead of creating one", async () => {
    setProjectGitHubLink('p1', { owner: 'jdoe', repo: 'hospital-acme', branch: 'main' });
    expect(await openAndPublish()).toMatchObject({ repoName: 'hospital-acme', useExisting: true });
  });

  // The dot was removed from the name, so the deploy looked for a repository "shopapp".
  it('names an existing repository exactly as GitHub does', async () => {
    setProjectGitHubLink('p1', { owner: 'jdoe', repo: 'shop.app', branch: 'main' });
    expect(await openAndPublish()).toMatchObject({ repoName: 'shop.app', useExisting: true });
  });

  it("still creates a new repository when the project's repository belongs to someone else", async () => {
    setProjectGitHubLink('p1', { owner: 'acme-org', repo: 'hospital-acme', branch: 'main' });
    expect(await openAndPublish()).toMatchObject({ repoName: 'hospital-acme', useExisting: false });
  });
});

// A redeploy replaced every file of the repository with the generated ones, so
// commits made since were undone. The backend merges when it knows the base.
describe('useDeployment on a repository others commit to', () => {
  const answer = (overrides: Record<string, unknown>) => ({
    success: true, status: 'pushed', repo_name: 'hospital-acme', owner: 'jdoe', branch: 'main', files_uploaded: 1,
    conflict_branch: null, own_commit_sha: 'own-1', warnings: [], ...overrides,
  });
  const conflict = answer({ success: false, status: 'conflict', conflict_branch: 'besser/update-1', own_commit_sha: 'own-2' });

  const deploy = async (result: unknown) => {
    deployToRender.mockReset();
    deployToRender.mockResolvedValue(result);
    const hook = renderHook(() => useDeployment({ currentProject: project, isDeploymentAvailable: true }));
    act(() => hook.result.current.handleDeploymentTargetChange('webapp'));
    await act(() => hook.result.current.handlePublishToRender());
    return { hook, sent: deployToRender.mock.calls[0][1] };
  };

  beforeEach(() => {
    setProjectGitHubLink('p1', { owner: 'jdoe', repo: 'hospital-acme', branch: 'main', baseCommitSha: 'saved' });
  });

  it('sends the last synced commit, then the commit of the last deploy', async () => {
    expect((await deploy(answer({}))).sent).toMatchObject({ baseCommitSha: 'saved', deployCommitShas: [] });
    expect(getProjectGitHubLink('p1')?.baseCommitSha).toBe('own-1');
    expect((await deploy(answer({}))).sent).toMatchObject({ baseCommitSha: 'own-1', deployCommitShas: ['own-1'] });
  });

  it('sends no commit of another repository', async () => {
    await deploy(answer({}));
    setProjectGitHubLink('p1', { owner: 'jdoe', repo: 'other', branch: 'main', baseCommitSha: 'other-sha' });
    const { sent } = await deploy(answer({}));
    expect(sent).toMatchObject({ repoName: 'hospital-acme', deployCommitShas: ['own-1'] });
    expect(sent.baseCommitSha).toBeUndefined();
    expect(getProjectGitHubLink('p1')?.baseCommitSha).toBe('other-sha');
  });

  it('keeps the synced commit of a branch the deploy did not go to', async () => {
    setProjectGitHubLink('p1', { owner: 'jdoe', repo: 'hospital-acme', branch: 'dev', baseCommitSha: 'saved' });
    await deploy(answer({}));
    expect(getProjectGitHubLink('p1')?.baseCommitSha).toBe('saved');
  });

  it('shows a deploy left on its own branch, and keeps the base until it is merged', async () => {
    await deploy(answer({}));
    captureEvent.mockClear();

    const { hook } = await deploy(conflict);

    expect(hook.result.current.isDeployResultOpen).toBe(true);
    const events = captureEvent.mock.calls.filter(([event]) => event.startsWith('render_deploy_'));
    expect(events.map(([event]) => event)).toEqual(['render_deploy_started', 'render_deploy_failure']);
    expect(events[1][1]).toMatchObject({ stage: 'conflict' });
    expect(getProjectGitHubLink('p1')).toMatchObject({
      baseCommitSha: 'own-1',
      pendingChange: { kind: 'conflict', branch: 'besser/update-1' },
    });
    expect((await deploy(answer({}))).sent.deployCommitShas).toEqual(['own-2', 'own-1']);
  });

  it('opens the pull request of a deploy left on its own branch', async () => {
    shownResult.current = conflict;
    createPullRequest.mockResolvedValue({ html_url: 'https://github.com/jdoe/hospital-acme/pull/7', number: 7 });
    const { hook } = await deploy(conflict);

    let url: string | null = null;
    await act(async () => { url = await hook.result.current.handleOpenDeployPullRequest(); });

    expect(url).toBe('https://github.com/jdoe/hospital-acme/pull/7');
    expect(createPullRequest).toHaveBeenCalledWith('session', expect.objectContaining({
      owner: 'jdoe', repo: 'hospital-acme', head: 'besser/update-1', base: 'main',
    }));
    expect(getProjectGitHubLink('p1')?.pendingChange).toMatchObject({ pullRequestNumber: 7, pullRequestUrl: url });
  });
});

// A deploy goes to the signed-in account. The dialog named the repository of the account before it.
describe('useDeployment after changing the GitHub account', () => {
  const deployAs = async (username: string, rename?: string) => {
    account.current = username;
    deployToRender.mockReset();
    deployToRender.mockImplementation(async (_project, options) => ({
      success: true, status: 'pushed', repo_name: options.repoName, owner: username, branch: 'main', files_uploaded: 1,
      conflict_branch: null, own_commit_sha: `by-${username}`, warnings: [],
    }));
    const { result } = renderHook(() => useDeployment({ currentProject: project, isDeploymentAvailable: true }));
    act(() => result.current.handleDeploymentTargetChange('webapp'));
    if (rename) act(() => result.current.setGithubRepoName(rename));
    const named = result.current.linkedRepo && `${result.current.linkedRepo.owner}/${result.current.linkedRepo.repo}`;
    await act(() => result.current.handlePublishToRender());
    const { repoName, useExisting, deployCommitShas } = deployToRender.mock.calls[0][1];
    return { named, repoName, useExisting, deployCommitShas };
  };

  it('names and uses the repository of the account that publishes', async () => {
    await deployAs('alice', 'shop');
    expect(await deployAs('bob', 'bobs-shop')).toEqual({ named: null, repoName: 'bobs-shop', useExisting: false, deployCommitShas: undefined });
    expect(await deployAs('bob')).toMatchObject({ named: 'bob/bobs-shop', repoName: 'bobs-shop', useExisting: true, deployCommitShas: ['by-bob'] });
    expect(await deployAs('Alice')).toMatchObject({ named: 'alice/shop', repoName: 'shop', useExisting: true, deployCommitShas: ['by-alice'] });
  });

  it('uses the repository it names when the account changes while the dialog is open', async () => {
    await deployAs('alice', 'shop');
    await deployAs('bob', 'bobs-shop');
    account.current = 'alice';
    const { result, rerender } = renderHook(() => useDeployment({ currentProject: project, isDeploymentAvailable: true }));
    act(() => result.current.handleDeploymentTargetChange('webapp'));
    account.current = 'bob';
    rerender();
    expect(result.current.linkedRepo).toMatchObject({ owner: 'bob', repo: 'bobs-shop' });
    deployToRender.mockClear();
    await act(() => result.current.handlePublishToRender());
    expect(deployToRender.mock.calls[0][1]).toMatchObject({ repoName: 'bobs-shop', useExisting: true });
  });

  it('"Create new instead" forgets the repository of this account only', async () => {
    await deployAs('alice', 'shop');
    await deployAs('bob', 'bobs-shop');
    account.current = 'alice';
    const { result } = renderHook(() => useDeployment({ currentProject: project, isDeploymentAvailable: true }));
    act(() => result.current.handleCreateNewInstead());
    act(() => result.current.handleDeploymentTargetChange('webapp'));
    expect(result.current.linkedRepo).toBeNull();
    expect(await deployAs('bob')).toMatchObject({ named: 'bob/bobs-shop' });
  });

  it('finds the repository of an account again after another one chose "Create new instead"', async () => {
    await deployAs('alice', 'shop');
    await deployAs('bob', 'bobs-shop');
    const { result } = renderHook(() => useDeployment({ currentProject: project, isDeploymentAvailable: true }));
    act(() => result.current.handleCreateNewInstead());
    act(() => result.current.handleDeploymentTargetChange('webapp'));
    expect(result.current.linkedRepo).toBeNull();
    expect(await deployAs('alice')).toMatchObject({ named: 'alice/shop', repoName: 'shop', useExisting: true, deployCommitShas: ['by-alice'] });
    expect(await deployAs('bob', 'bobs-second')).toMatchObject({ named: null, useExisting: false });
    expect(await deployAs('alice')).toMatchObject({ named: 'alice/shop' });
  });
});

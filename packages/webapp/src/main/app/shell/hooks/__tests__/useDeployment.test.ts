/**
 * The deploy analytics events carry no repository name, owner or URL: the
 * privacy policy promises no project names and no personal identity. A failed
 * deploy says where it failed and how (stage, HTTP status), never the message.
 */
import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { BesserProject } from '../../../../shared/types/project';
import { ApiError } from '../../../../shared/api/api-client';
import { setProjectGitHubLink } from '../../../../shared/services/storage/projectGitHubLink';

const captureEvent = vi.hoisted(() => vi.fn());
const deployToRender = vi.hoisted(() => vi.fn());
const buildPersonalizationMapping = vi.hoisted(() => vi.fn(() => [] as unknown[]));
const reportError = vi.hoisted(() => vi.fn());
const hasPersonalizationVariants = vi.hoisted(() => vi.fn(() => false));

vi.mock('../../../../shared/services/analytics/lazy-analytics', () => ({ captureEvent }));
vi.mock('../../../../shared/hooks/useGitHubAuth', () => ({
  useGitHubAuth: () => ({ isAuthenticated: true, githubSession: 'session', username: 'JDoe' }),
}));
vi.mock('../../../../features/deploy/hooks/useRenderDeploy', () => ({
  useRenderDeploy: () => ({ deployToRender, isDeploying: false, deploymentResult: null }),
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
  window.localStorage.clear();
  captureEvent.mockClear();
  deployToRender.mockReset();
  buildPersonalizationMapping.mockReset();
  buildPersonalizationMapping.mockReturnValue([]);
  reportError.mockReset();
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

import { beforeEach, describe, expect, it, vi } from 'vitest';

import { freeRepoName, repoSlug, saveProjectOnGithub } from '../saveProjectOnGithub';
import { createDefaultProject } from '../../../shared/types/project';
import {
  getProjectGitHubLink,
  modelFingerprint,
  setProjectGitHubLink,
} from '../../../shared/services/storage/projectGitHubLink';
import { createRepoForProject, listRepos } from '../../../shared/api/github';
import { resetGitHubAuthForTests, startGitHubAuth } from '../../../shared/services/github/githubAuth';
import { recordAssistantRequest, setTraceStorage } from '../../../shared/traceability/traceStore';
import { memoryTraceStorage } from '../../../shared/traceability/traceDatabase';
import type { ProjectExportEnvelope } from '../../../shared/utils/projectExportUtils';

vi.mock('react-toastify', () => ({ toast: { error: vi.fn(), success: vi.fn(), info: vi.fn() } }));
vi.mock('../../../shared/api/github', () => ({
  listRepos: vi.fn(),
  createRepoForProject: vi.fn(),
}));
vi.mock('../../../shared/api/apiInfo', () => ({ getApiInfo: async () => ({ besser_version: '8.10.1' }) }));

const repo = (name: string, owner = 'octocat') => ({
  id: 1,
  name,
  full_name: `${owner}/${name}`,
  description: null,
  html_url: '',
  private: true,
  updated_at: '',
  default_branch: 'main',
  topics: [],
  can_push: true,
});
const listing = (...repositories: ReturnType<typeof repo>[]) => ({ repositories, truncated: false });

beforeEach(() => {
  resetGitHubAuthForTests();
  localStorage.clear();
  vi.mocked(listRepos).mockReset();
  vi.mocked(createRepoForProject).mockReset();
});

describe('repoSlug', () => {
  it('turns a project name into a GitHub repository name', () => {
    expect(repoSlug('New_Project')).toBe('new_project');
    expect(repoSlug('  Hotel Booking App! ')).toBe('hotel-booking-app');
    expect(repoSlug('_Shop_')).toBe('shop');
    expect(repoSlug('Café')).toBe('caf');
  });

  it('falls back to a fixed name when nothing usable is left', () => {
    expect(repoSlug('***')).toBe('besser-project');
  });

  it("keeps to GitHub's 100-character limit", () => {
    expect(repoSlug('a'.repeat(150))).toHaveLength(100);
  });
});

describe('freeRepoName', () => {
  it('keeps the slug when it is free', () => {
    expect(freeRepoName('shop', ['other'])).toBe('shop');
  });

  it('adds the first free numeric suffix, ignoring case', () => {
    expect(freeRepoName('shop', ['Shop', 'shop-2'])).toBe('shop-3');
  });

  it('stays within 100 characters with a suffix', () => {
    const slug = 'a'.repeat(100);
    const name = freeRepoName(slug, [slug]);
    expect(name).toHaveLength(100);
    expect(name.endsWith('-2')).toBe(true);
  });
});

describe('saveProjectOnGithub', () => {
  it('creates a private repo under a free name and links the project as in sync', async () => {
    const project = createDefaultProject('Shop', 'A shop', 'me');
    vi.mocked(listRepos).mockResolvedValue(listing(repo('shop'), repo('notes')));
    vi.mocked(createRepoForProject).mockResolvedValue({
      success: true,
      owner: 'octocat',
      repo_url: 'https://github.com/octocat/shop-2',
      commit_sha: 'abc123',
      branch: 'main',
      message: '',
    });

    const link = await saveProjectOnGithub('session', project);

    expect(createRepoForProject).toHaveBeenCalledWith(
      'session',
      expect.objectContaining({
        repo_name: 'shop-2',
        description: 'A shop',
        is_private: true,
        project_data: project,
      }),
    );
    expect(link).toEqual({ owner: 'octocat', repo: 'shop-2', branch: 'main' });
    const stored = getProjectGitHubLink(project.id);
    expect(stored).toMatchObject({ owner: 'octocat', repo: 'shop-2', branch: 'main', baseCommitSha: 'abc123' });
    expect(stored?.syncedModel).toBe(modelFingerprint(project));
  });

  it("does not count another owner's repository as taken: the repo is created in the user's account", async () => {
    window.history.replaceState({}, '', '/#github_session=session_token_1234567890&username=octocat');
    startGitHubAuth();
    const project = createDefaultProject('Shop', '', 'me');
    vi.mocked(listRepos).mockResolvedValue(listing(repo('shop', 'acme')));
    vi.mocked(createRepoForProject).mockResolvedValue({
      success: true,
      owner: 'octocat',
      repo_url: 'https://github.com/octocat/shop',
      commit_sha: 'abc',
      branch: 'main',
      message: '',
    });

    await saveProjectOnGithub('session', project);

    expect(createRepoForProject).toHaveBeenCalledWith('session', expect.objectContaining({ repo_name: 'shop' }));
  });

  it('tries the plain slug when the repository list cannot be read', async () => {
    const project = createDefaultProject('Shop', '', 'me');
    vi.mocked(listRepos).mockRejectedValue(new Error('offline'));
    vi.mocked(createRepoForProject).mockResolvedValue({
      success: true,
      owner: 'octocat',
      repo_url: 'https://github.com/octocat/shop',
      commit_sha: 'abc',
      branch: 'main',
      message: '',
    });
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});

    await saveProjectOnGithub('session', project);

    expect(createRepoForProject).toHaveBeenCalledWith('session', expect.objectContaining({ repo_name: 'shop' }));
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });

  it('leaves the project unlinked when the repository cannot be created', async () => {
    const project = createDefaultProject('Shop', '', 'me');
    vi.mocked(listRepos).mockResolvedValue(listing());
    vi.mocked(createRepoForProject).mockRejectedValue(new Error('An internal error occurred'));

    await expect(saveProjectOnGithub('session', project)).rejects.toThrow('An internal error occurred');
    expect(getProjectGitHubLink(project.id)).toBeNull();
  });

  // The save runs in the background after the hub closes. A user who links the
  // new project to an existing repository meanwhile keeps that link.
  it('creates nothing when the project was linked to a repository before the save got to it', async () => {
    const project = createDefaultProject('New_Project', '', 'me');
    vi.mocked(listRepos).mockImplementation(async () => {
      setProjectGitHubLink(project.id, { owner: 'octocat', repo: 'ddd', branch: 'main' });
      return listing();
    });

    expect(await saveProjectOnGithub('session', project)).toBeNull();
    expect(createRepoForProject).not.toHaveBeenCalled();
    expect(getProjectGitHubLink(project.id)).toMatchObject({ repo: 'ddd' });
  });

  it('keeps a link made while the repository was being created', async () => {
    const project = createDefaultProject('New_Project', '', 'me');
    vi.mocked(listRepos).mockResolvedValue(listing());
    vi.mocked(createRepoForProject).mockImplementation(async () => {
      setProjectGitHubLink(project.id, { owner: 'octocat', repo: 'ddd', branch: 'main' });
      return {
        success: true,
        owner: 'octocat',
        repo_url: 'https://github.com/octocat/new_project',
        commit_sha: 'abc',
        branch: 'main',
        message: '',
      };
    });

    expect(await saveProjectOnGithub('session', project)).toBeNull();
    expect(getProjectGitHubLink(project.id)).toMatchObject({ repo: 'ddd' });
  });

  it('writes the BESSER version, and the trace of a project that records one, into the repo (G14, G40)', async () => {
    // quizapplication@caedc43 buml/diagrams.json: besserVersion absent, no trace, though the project recorded one.
    setTraceStorage(memoryTraceStorage());
    const project = createDefaultProject('Shop', '', 'me');
    project.settings.traceabilityEnabled = true;
    // The trace goes only after a yes in the push dialog; this save shows no choice.
    project.settings.publishAssistantConversation = true;
    await recordAssistantRequest(project, 'A shop');
    vi.mocked(listRepos).mockResolvedValue(listing());
    vi.mocked(createRepoForProject).mockResolvedValue({
      success: true,
      owner: 'octocat',
      repo_url: 'https://github.com/octocat/shop',
      commit_sha: 'abc',
      branch: 'main',
      message: '',
    });

    await saveProjectOnGithub('session', project);

    const sent = vi.mocked(createRepoForProject).mock.calls[0][1].project_export as ProjectExportEnvelope;
    expect(sent.besserVersion).toBe('8.10.1');
    expect(sent.trace?.operations.length).toBeGreaterThan(0);
  });
});

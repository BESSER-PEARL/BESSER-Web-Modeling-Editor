/**
 * Editor #49: after a first Render deploy the dialog only offered Render and
 * the repository, so the user never learned where the app would live. When
 * the backend returns the live URL, first deploy included, the dialog links it.
 */

import React from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { DeployResultDialog } from '../DeployResultDialog';
import type { DeployToRenderResult } from '../../hooks/useRenderDeploy';

afterEach(() => cleanup());

const result = (overrides: Partial<DeployToRenderResult>): DeployToRenderResult => ({
  success: true,
  status: 'pushed',
  branch: 'main',
  conflict_branch: null,
  own_commit_sha: 'abc',
  warnings: [],
  missing_elements: [],
  repo_url: 'https://github.com/jdoe/hotel',
  repo_name: 'hotel',
  owner: 'jdoe',
  files_uploaded: 12,
  message: 'ok',
  is_first_deploy: true,
  deployment_type: 'webapp',
  deployment_urls: {
    github: 'https://github.com/jdoe/hotel',
    render: 'https://render.com/deploy?repo=https://github.com/jdoe/hotel',
    live_frontend: 'https://hotel-frontend-abc123.onrender.com',
  },
  ...overrides,
});

const linkNamed = (name: RegExp) => screen.queryByRole('link', { name });

describe('DeployResultDialog live URL (#49)', () => {
  it('links the live app on a first deploy, keeping Render as the first step', () => {
    render(<DeployResultDialog open deploymentResult={result({})} onOpenChange={() => {}} />);
    expect(linkNamed(/Open Render Deployment/)?.getAttribute('href')).toBe(
      'https://render.com/deploy?repo=https://github.com/jdoe/hotel',
    );
    expect(linkNamed(/Open Live App/)?.getAttribute('href')).toBe('https://hotel-frontend-abc123.onrender.com');
  });

  it('links the live agent on a first agent deploy', () => {
    const agent = result({
      deployment_type: 'agent',
      deployment_urls: {
        github: 'https://github.com/jdoe/hotel',
        render: 'https://render.com/deploy?repo=x',
        live_chatbot: 'https://hotel-chatbot-abc123.onrender.com',
      },
    });
    render(<DeployResultDialog open deploymentResult={agent} onOpenChange={() => {}} />);
    expect(linkNamed(/Open Live Agent/)?.getAttribute('href')).toBe('https://hotel-chatbot-abc123.onrender.com');
  });

  it('control: a redeploy opens the live app as the main action', () => {
    render(<DeployResultDialog open deploymentResult={result({ is_first_deploy: false })} onOpenChange={() => {}} />);
    expect(linkNamed(/Open Live App/)?.getAttribute('href')).toBe('https://hotel-frontend-abc123.onrender.com');
    expect(linkNamed(/Open Render Deployment/)).toBeNull();
  });

  it('a first deploy without a live URL (older backend) offers no live link', () => {
    const older = result({ deployment_urls: { github: 'https://github.com/jdoe/hotel', render: 'https://render.com/deploy' } });
    render(<DeployResultDialog open deploymentResult={older} onOpenChange={() => {}} />);
    expect(linkNamed(/Open Live App/)).toBeNull();
    expect(linkNamed(/Open Render Deployment/)).not.toBeNull();
  });
});

describe('DeployResultDialog when the repository changed since the last deploy', () => {
  const conflict = result({ success: false, status: 'conflict', conflict_branch: 'besser/update-1', is_first_deploy: false });

  it('names the branch of a deploy that did not land and offers the pull request, not the app', async () => {
    const url = 'https://github.com/jdoe/hotel/pull/7';
    const onOpenPullRequest = vi.fn().mockResolvedValue(url);
    const open = vi.spyOn(window, 'open').mockReturnValue(null);
    render(
      <DeployResultDialog open deploymentResult={conflict} onOpenChange={() => {}} onOpenPullRequest={onOpenPullRequest} />,
    );

    expect(screen.getByRole('alert').textContent).toContain('besser/update-1');
    expect(screen.queryByText(/success/i)).toBeNull();
    expect(linkNamed(/Open Live App|Render/)).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: /pull request/i }));
    expect((await screen.findByRole('link', { name: /pull request/i })).getAttribute('href')).toBe(url);
    expect(open).toHaveBeenCalledWith(url, '_blank', 'noopener,noreferrer');
    open.mockRestore();
  });

  it('names what merging the pull request would remove from the repository', () => {
    const { rerender } = render(
      <DeployResultDialog open deploymentResult={{ ...conflict, missing_elements: ['Member', 'Book.isbn'] }} onOpenChange={() => {}} />,
    );
    expect(screen.getByRole('alert').textContent).toContain('The repository also has Member, Book.isbn, which');

    const many = Array.from({ length: 13 }, (_, i) => `C${i}`);
    rerender(<DeployResultDialog open deploymentResult={{ ...conflict, missing_elements: many }} onOpenChange={() => {}} />);
    expect(screen.getByRole('alert').textContent).toContain('C8, C9 (+3), which');

    rerender(<DeployResultDialog open deploymentResult={conflict} onOpenChange={() => {}} />);
    expect(screen.getByRole('alert').textContent).not.toContain('also has');
  });

  it('says that other changes were kept after a merge', () => {
    const { rerender } = render(<DeployResultDialog open deploymentResult={result({ status: 'merged' })} onOpenChange={() => {}} />);
    expect(screen.queryByText(/Other changes in the repository were kept/)).not.toBeNull();
    rerender(<DeployResultDialog open deploymentResult={result({})} onOpenChange={() => {}} />);
    expect(screen.queryByText(/Other changes in the repository were kept/)).toBeNull();
  });
});

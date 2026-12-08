/**
 * Editor #49: after a first Render deploy the dialog only offered Render and
 * the repository, so the user never learned where the app would live. When
 * the backend returns the live URL, first deploy included, the dialog links it.
 */

import React from 'react';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { DeployResultDialog } from '../DeployResultDialog';
import type { DeployToRenderResult } from '../../hooks/useRenderDeploy';

afterEach(() => cleanup());

const result = (overrides: Partial<DeployToRenderResult>): DeployToRenderResult => ({
  success: true,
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
    const older = result({
      deployment_urls: { github: 'https://github.com/jdoe/hotel', render: 'https://render.com/deploy' },
    });
    render(<DeployResultDialog open deploymentResult={older} onOpenChange={() => {}} />);
    expect(linkNamed(/Open Live App/)).toBeNull();
    expect(linkNamed(/Open Render Deployment/)).not.toBeNull();
  });
});

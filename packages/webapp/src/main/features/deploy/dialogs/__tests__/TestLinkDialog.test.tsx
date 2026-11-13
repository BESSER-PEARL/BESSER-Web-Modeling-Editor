import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { TestLinkDialog } from '../TestLinkDialog';
import type { TestLinkView } from '../../hooks/useTestLink';

const URL = 'https://abc123def456.apps.example.org';

const renderDialog = (view: TestLinkView, lifetimeHours: number | null = null) => {
  const onDeploy = vi.fn();
  const onRemove = vi.fn();
  render(
    <TestLinkDialog
      open
      view={view}
      lifetimeHours={lifetimeHours}
      removing={false}
      onOpenChange={() => {}}
      onDeploy={onDeploy}
      onRemove={onRemove}
    />,
  );
  return { onDeploy, onRemove };
};

describe('TestLinkDialog', () => {
  it('says what happens before the first deploy, with the lifetime in days', () => {
    const { onDeploy } = renderDialog({ kind: 'intro' }, 168);
    expect(screen.getByText('Anyone who has the link can open the app.')).toBeInTheDocument();
    expect(screen.getByText('The app starts with no data.')).toBeInTheDocument();
    expect(screen.getByText('It is removed after 7 days.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Get a test link' }));
    expect(onDeploy).toHaveBeenCalledTimes(1);
  });

  it('gives the lifetime in hours when it is not whole days', () => {
    renderDialog({ kind: 'intro' }, 36);
    expect(screen.getByText('It is removed after 36 hours.')).toBeInTheDocument();
  });

  it('stays general about the lifetime before the server has said it', () => {
    renderDialog({ kind: 'intro' });
    expect(screen.getByText('It is removed automatically after a limited time.')).toBeInTheDocument();
  });

  it('shows progress while deploying, with nothing to start twice', () => {
    renderDialog({ kind: 'deploying' });
    expect(screen.getByRole('status')).toHaveTextContent('Deploying the web app…');
    expect(screen.getByRole('status')).toHaveTextContent('about 20 seconds');
    expect(screen.queryByRole('button', { name: /Get a test link|Deploy again/ })).not.toBeInTheDocument();
  });

  it('shows the link, its expiry, and the deploy-again and remove actions when ready', () => {
    const { onDeploy, onRemove } = renderDialog({ kind: 'ready', url: URL, expires: 1_800_000_000 });
    expect(screen.getByText(URL)).toHaveAttribute('href', URL);
    expect(screen.getByRole('link', { name: 'Open app' })).toHaveAttribute('target', '_blank');
    expect(screen.getByRole('button', { name: 'Copy link' })).toBeInTheDocument();
    expect(screen.getByText(/^Online until /)).toBeInTheDocument();
    expect(screen.getByText(/replaces the app .* and empties its data/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Deploy again' }));
    fireEvent.click(screen.getByRole('button', { name: 'Remove' }));
    expect(onDeploy).toHaveBeenCalledTimes(1);
    expect(onRemove).toHaveBeenCalledTimes(1);
  });

  it("shows the backend's error and a way to try again", () => {
    const { onDeploy } = renderDialog({ kind: 'failed', message: 'The app host is full. Please try again later.' });
    expect(screen.getByRole('alert')).toHaveTextContent('The app host is full. Please try again later.');
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(onDeploy).toHaveBeenCalledTimes(1);
  });

  it('says when the app expired or was removed, and offers a new one', () => {
    const { onDeploy } = renderDialog({ kind: 'expired' });
    expect(screen.getByText(/has expired or was removed/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Get a test link' }));
    expect(onDeploy).toHaveBeenCalledTimes(1);
  });
});

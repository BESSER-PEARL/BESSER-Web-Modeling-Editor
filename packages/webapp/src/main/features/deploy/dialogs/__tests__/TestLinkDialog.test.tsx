import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { TestLinkDialog } from '../TestLinkDialog';
import type { TestLinkView } from '../../hooks/useTestLink';

const URL = 'https://abc123def456.apps.example.org';

const renderDialog = (
  view: TestLinkView,
  lifetimeHours: number | null = null,
  onShowInEditor?: () => void,
  warnings: string[] = [],
) => {
  const onDeploy = vi.fn();
  const onRetry = vi.fn();
  const onRemove = vi.fn();
  render(
    <TestLinkDialog
      open
      view={view}
      warnings={warnings}
      lifetimeHours={lifetimeHours}
      removing={false}
      onOpenChange={() => {}}
      onDeploy={onDeploy}
      onRetry={onRetry}
      onRemove={onRemove}
      onShowInEditor={onShowInEditor}
    />,
  );
  return { onDeploy, onRetry, onRemove };
};

describe('TestLinkDialog', () => {
  it('says what happens before the first deploy, with the lifetime in days', () => {
    const { onDeploy } = renderDialog({ kind: 'intro' }, 168);
    expect(screen.getByText('Anyone who has the link can open the app.')).toBeInTheDocument();
    expect(
      screen.getByText(
        'The app runs on the BESSER test server, in a sandbox with no internet access: a FastAPI backend, a SQLite database and a React frontend.',
      ),
    ).toBeInTheDocument();
    expect(screen.getByText('Use invented test data only: nothing personal or confidential.')).toBeInTheDocument();
    expect(screen.getByText('The app starts with no data.')).toBeInTheDocument();
    expect(
      screen.getByText(
        'After an update, the app keeps its data when only its look changed, and starts empty when its data model or backend changed.',
      ),
    ).toBeInTheDocument();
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
    const { onDeploy, onRemove } = renderDialog({
      kind: 'ready',
      url: URL,
      expires: 1_800_000_000,
      deployedAt: 1_799_395_200,
      source: 'generator',
    });
    expect(screen.getByText(URL)).toHaveAttribute('href', URL);
    expect(screen.getByRole('link', { name: 'Open app' })).toHaveAttribute('target', '_blank');
    expect(screen.getByRole('button', { name: 'Copy link' })).toBeInTheDocument();
    expect(screen.getByText(/^Generated from the model · Online until /)).toBeInTheDocument();
    expect(
      screen.getByText(/replaces the app with the web app generated from the model\. After an update/),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Deploy again' }));
    fireEvent.click(screen.getByRole('button', { name: 'Remove' }));
    expect(onDeploy).toHaveBeenCalledTimes(1);
    expect(onRemove).toHaveBeenCalledTimes(1);
  });

  it('offers to show the ready app in the editor where there is room for it', () => {
    const onShowInEditor = vi.fn();
    renderDialog(
      { kind: 'ready', url: URL, expires: null, deployedAt: null, source: 'generator' },
      null,
      onShowInEditor,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Show in the editor' }));
    expect(onShowInEditor).toHaveBeenCalledTimes(1);
  });

  it('has no "Show in the editor" without room for the panel', () => {
    renderDialog({ kind: 'ready', url: URL, expires: null, deployedAt: null, source: 'generator' });
    expect(screen.queryByRole('button', { name: 'Show in the editor' })).not.toBeInTheDocument();
  });

  it('says when the app the agent wrote is ready', () => {
    renderDialog({ kind: 'ready', url: URL, expires: null, deployedAt: null, source: 'agent_run' });
    expect(screen.getByText('Written by the Spec-Driven Agent')).toBeInTheDocument();
  });

  it("shows the deploy's warnings with the ready app, as a note and not an error", () => {
    const warning =
      "The app's pages may not reach its backend on the test link, because the frontend never reads VITE_API_URL. " +
      'Ask the agent to read the API address from VITE_API_URL.';
    renderDialog({ kind: 'ready', url: URL, expires: null, deployedAt: null, source: 'agent_run' }, null, undefined, [
      warning,
    ]);
    expect(screen.getByRole('note')).toHaveTextContent(warning);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Open app' })).toHaveAttribute('href', URL);
  });

  it('says when the web app generated from the model went online without its agent', () => {
    const warning =
      'The app is online without its agent: test apps have no internet access, and an agent needs to reach its ' +
      "LLM provider. The agent's chat will not answer.";
    renderDialog({ kind: 'ready', url: URL, expires: null, deployedAt: null, source: 'generator' }, null, undefined, [
      warning,
    ]);
    expect(screen.getByRole('note')).toHaveTextContent(warning);
    expect(screen.getByText('Generated from the model')).toBeInTheDocument();
  });

  it('shows no warning note when the deploy had none', () => {
    renderDialog({ kind: 'ready', url: URL, expires: null, deployedAt: null, source: 'agent_run' });
    expect(screen.queryByRole('note')).not.toBeInTheDocument();
  });

  it('says an update keeps the running version online', () => {
    renderDialog({
      kind: 'deploying',
      previous: { url: URL, expires: null, deployedAt: 1, source: 'generator' },
    });
    expect(screen.getByRole('status')).toHaveTextContent('Updating the test app…');
    expect(screen.getByRole('status')).toHaveTextContent(
      'The current version stays online until the new one is ready.',
    );
  });

  it("shows the backend's error and a way to try again", () => {
    const { onDeploy, onRetry } = renderDialog({
      kind: 'failed',
      message: 'The app host is full. Please try again later.',
    });
    expect(screen.getByRole('alert')).toHaveTextContent('The app host is full. Please try again later.');
    expect(screen.queryByText('Details')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(onRetry).toHaveBeenCalledTimes(1);
    expect(onDeploy).not.toHaveBeenCalled();
  });

  it('shows the first line of a multi-line error as the message and the rest as folded monospace detail', () => {
    const lines = [
      'The app needs the Python package yfinance, which test apps cannot use.',
      'ERROR: Could not find a version that satisfies the requirement yfinance',
      'ERROR: No matching distribution found for yfinance',
    ];
    renderDialog({
      kind: 'failed',
      message: lines.join('\n'),
      previous: { url: URL, expires: null, deployedAt: 1, source: 'generator' },
    });
    const alert = screen.getByRole('alert');
    expect(alert.querySelector('p')).toHaveTextContent(lines[0]);
    expect(alert.querySelector('p')).not.toHaveTextContent(lines[1]);
    const details = alert.querySelector('details')!;
    expect(details).not.toHaveAttribute('open');
    expect(screen.getByText('Details').tagName).toBe('SUMMARY');
    const detail = details.querySelector('pre')!;
    expect(detail.textContent).toBe(`${lines[1]}\n${lines[2]}`);
    expect(detail).toHaveClass('font-mono', 'whitespace-pre-wrap', 'overflow-auto');
    expect(screen.getByText('The previous version is still online.')).toBeInTheDocument();
  });

  it('says when the app expired or was removed, and offers a new one', () => {
    const { onDeploy } = renderDialog({ kind: 'expired' });
    expect(screen.getByText(/has expired or was removed/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Get a test link' }));
    expect(onDeploy).toHaveBeenCalledTimes(1);
  });
});

import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { TooltipProvider } from '@/components/ui/tooltip';
import { DeployMenu } from '../menus/DeployMenu';

const renderOpen = (props: Partial<React.ComponentProps<typeof DeployMenu>> = {}) => {
  const onOpenDeployDialog = vi.fn();
  render(
    <TooltipProvider>
      <DeployMenu
        outlineButtonClass=""
        isAuthenticated
        githubLoading={false}
        isDeploymentAvailable
        onGitHubLogin={vi.fn()}
        onOpenDeployDialog={onOpenDeployDialog}
        {...props}
      />
    </TooltipProvider>,
  );
  fireEvent.keyDown(screen.getByRole('button', { name: 'Deploy' }), { key: 'ArrowDown' });
  return { onOpenDeployDialog };
};

describe('DeployMenu', () => {
  it('disables publishing and says why when GitHub is not connected', () => {
    const { onOpenDeployDialog } = renderOpen({ isAuthenticated: false });

    expect(screen.getByRole('menuitem', { name: 'Connect GitHub to Deploy' })).not.toHaveAttribute('data-disabled');
    const publish = screen.getByRole('menuitem', { name: 'Publish to Render…' });
    expect(publish).toHaveAttribute('data-disabled');
    expect(publish).toHaveAccessibleDescription('Connect GitHub first');

    fireEvent.click(publish);
    expect(onOpenDeployDialog).not.toHaveBeenCalled();
  });

  it('keeps publishing enabled with no hint once GitHub is connected', () => {
    const { onOpenDeployDialog } = renderOpen();

    expect(screen.queryByRole('menuitem', { name: 'Connect GitHub to Deploy' })).toBeNull();
    const publish = screen.getByRole('menuitem', { name: 'Publish to Render…' });
    expect(publish).not.toHaveAttribute('data-disabled');
    expect(screen.queryByText('Connect GitHub first')).toBeNull();

    fireEvent.click(publish);
    expect(onOpenDeployDialog).toHaveBeenCalledTimes(1);
  });

  it('explains a disabled item when the current diagram cannot be deployed', () => {
    renderOpen({ isDeploymentAvailable: false });

    const publish = screen.getByRole('menuitem', { name: 'Publish to Render…' });
    expect(publish).toHaveAttribute('data-disabled');
    expect(publish).toHaveAccessibleDescription('Deploy is available for Web App and Agent diagrams.');
  });

  it('offers Go live for a linked repo even where the classic deploy does not apply', () => {
    const { onOpenDeployDialog } = renderOpen({ isDeploymentAvailable: false, deployGoesLive: true });

    const goLive = screen.getByRole('menuitem', { name: 'Go live from GitHub' });
    expect(goLive).not.toHaveAttribute('data-disabled');
    fireEvent.click(goLive);
    expect(onOpenDeployDialog).toHaveBeenCalledTimes(1);
  });

  it('has no test link when the server does not offer it', () => {
    renderOpen();
    expect(screen.queryByRole('menuitem', { name: 'Get a test link' })).not.toBeInTheDocument();
  });

  it("says why there is no test link on the desktop app's own backend", () => {
    (window as unknown as { besserDesktop?: unknown }).besserDesktop = {
      isDesktop: true,
      runtime: { backendUrl: 'http://127.0.0.1:19000/besser_api', agentWsUrl: '', activeBackend: 'local' },
    };
    try {
      renderOpen({ canGetTestLink: true });
      const item = screen.getByRole('menuitem', { name: 'Get a test link' });
      expect(item).toHaveAttribute('data-disabled');
      expect(item).toHaveAccessibleDescription(
        'Not with the backend on this computer: test links need a BESSER app host',
      );
    } finally {
      delete (window as unknown as { besserDesktop?: unknown }).besserDesktop;
    }
  });

  it('offers a test link without GitHub when the project has a web app', () => {
    const onOpenTestLink = vi.fn();
    renderOpen({ isAuthenticated: false, onOpenTestLink, canGetTestLink: true });

    const item = screen.getByRole('menuitem', { name: 'Get a test link' });
    expect(item).not.toHaveAttribute('data-disabled');
    fireEvent.click(item);
    expect(onOpenTestLink).toHaveBeenCalledTimes(1);
  });

  it('explains a disabled test link when the project has no web app', () => {
    renderOpen({ onOpenTestLink: vi.fn(), canGetTestLink: false });

    const item = screen.getByRole('menuitem', { name: 'Get a test link' });
    expect(item).toHaveAttribute('data-disabled');
    expect(item).toHaveAccessibleDescription('Needs a class diagram and a GUI');
  });

  it('has no test-app panel item where there is no room for it or no test links', () => {
    renderOpen({ onOpenTestLink: vi.fn(), canGetTestLink: true });
    expect(screen.queryByRole('menuitem', { name: /test app/ })).not.toBeInTheDocument();
  });

  it('shows the test app in the editor from the Deploy menu', () => {
    const onToggleAppPreview = vi.fn();
    renderOpen({ onToggleAppPreview });
    fireEvent.click(screen.getByRole('menuitem', { name: 'Show the test app in the editor' }));
    expect(onToggleAppPreview).toHaveBeenCalledTimes(1);
  });

  it('offers to hide the test app while it is shown', () => {
    renderOpen({ onToggleAppPreview: vi.fn(), isAppPreviewOpen: true });
    expect(screen.getByRole('menuitem', { name: 'Hide the test app' })).toBeInTheDocument();
  });
});

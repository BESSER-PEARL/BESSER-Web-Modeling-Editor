/**
 * The test app beside the canvas: each state of the test URL, the sandboxed
 * frame, a reload when a new version is ready, the running version kept on
 * screen during and after an update, its resizable width, and one state shared
 * with the test-URL dialog.
 */
import React, { useState } from 'react';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TooltipProvider } from '@/components/ui/tooltip';

const api = vi.hoisted(() => ({
  createTestApp: vi.fn(),
  redeployTestApp: vi.fn(),
  createTestAppFromRun: vi.fn(),
  redeployTestAppFromRun: vi.fn(),
  getTestAppStatus: vi.fn(),
  removeTestApp: vi.fn(),
}));
vi.mock('../../../../shared/services/analytics/lazy-analytics', () => ({ captureEvent: vi.fn() }));
vi.mock('../../../../shared/api/appHost', () => api);
vi.mock('../../../../shared/api/github', () => ({ isAppHostAvailable: () => Promise.resolve(true) }));

import { setProjectTestApp } from '../../../../shared/services/storage/testAppStorage';
import { createDefaultProject } from '../../../../shared/types/project';
import { TestLinkDialog } from '../../dialogs/TestLinkDialog';
import { TEST_LINK_POLL_MS, useTestLink, type RunningApp, type TestLinkView } from '../../hooks/useTestLink';
import { AppPreviewPanel, clampPanelWidth } from '../AppPreviewPanel';

const NAME = 'demohotel1';
const URL = `https://${NAME}.apps.example.org`;
const app = (deployedAt: number | null = 1_799_395_200): RunningApp => ({
  url: URL,
  expires: 1_800_000_000,
  deployedAt,
  source: 'generator',
});
const ready = (deployedAt: number | null = 1_799_395_200): TestLinkView => ({ kind: 'ready', ...app(deployedAt) });
const API_URL_WARNING =
  "The app's pages may not reach its backend on the test URL, because the frontend never reads VITE_API_URL. " +
  'Ask the agent to read the API address from VITE_API_URL.';
const NO_WARNINGS: string[] = [];

const renderPanel = (view: TestLinkView, canDeploy = true, warnings = NO_WARNINGS) => {
  const onDeploy = vi.fn();
  const onRetry = vi.fn();
  const onRemove = vi.fn();
  const onClose = vi.fn();
  const panel = (next: TestLinkView, nextWarnings: string[]) => (
    <TooltipProvider>
      <AppPreviewPanel
        view={next}
        warnings={nextWarnings}
        canDeploy={canDeploy}
        onDeploy={onDeploy}
        onRetry={onRetry}
        onRemove={onRemove}
        onClose={onClose}
      />
    </TooltipProvider>
  );
  const { rerender, unmount } = render(panel(view, warnings));
  return {
    onDeploy,
    onRetry,
    onRemove,
    onClose,
    rerender: (next: TestLinkView, nextWarnings = warnings) => rerender(panel(next, nextWarnings)),
    unmount,
  };
};

const frame = () => screen.getByTitle("The project's test app");
const handle = () => screen.getByRole('separator', { name: 'Resize the test app panel' });
const panelWidth = () => document.documentElement.style.getPropertyValue('--app-preview-width');

const setWindowWidth = (width: number) => {
  Object.defineProperty(window, 'innerWidth', { configurable: true, value: width });
  window.dispatchEvent(new Event('resize'));
};

beforeEach(() => {
  sessionStorage.clear();
  setWindowWidth(1440);
});

describe('AppPreviewPanel', () => {
  it('offers to deploy when the project has no test app yet', () => {
    const { onDeploy } = renderPanel({ kind: 'intro' });
    expect(screen.getByRole('complementary', { name: 'Test app' })).toBeInTheDocument();
    expect(screen.getByText('This project has no test app yet.')).toBeInTheDocument();
    expect(screen.queryByTitle("The project's test app")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Get a test URL' }));
    expect(onDeploy).toHaveBeenCalledTimes(1);
  });

  it('says why it cannot deploy a project without a web app', () => {
    const { onDeploy } = renderPanel({ kind: 'intro' }, false);
    const button = screen.getByRole('button', { name: 'Get a test URL' });
    expect(button).toBeDisabled();
    expect(button).toHaveAccessibleDescription('Needs a class diagram and a GUI');
    fireEvent.click(button);
    expect(onDeploy).not.toHaveBeenCalled();
  });

  it('shows progress while the app is deploying, with no frame and nothing to start twice', () => {
    renderPanel({ kind: 'deploying' });
    expect(screen.getByRole('status')).toHaveTextContent('Deploying the web app…');
    expect(screen.getByRole('status')).toHaveTextContent('The app appears here when it is ready.');
    expect(screen.queryByRole('button', { name: 'Get a test URL' })).not.toBeInTheDocument();
    expect(screen.queryByTitle("The project's test app")).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Reload the app' })).not.toBeInTheDocument();
  });

  it('shows the ready app in a sandboxed frame with its address and actions', () => {
    const { onClose } = renderPanel(ready());
    // The technology of the test app, and where it runs.
    const subtitle = screen.getByText('Generated from the model: FastAPI, SQLite and React');
    expect(subtitle).toHaveAttribute(
      'title',
      'Generated from the model: FastAPI, SQLite and React\nRuns on the BESSER test server, in a sandbox with no internet access.',
    );
    const iframe = frame();
    expect(iframe).toHaveAttribute('src', URL);
    expect(iframe).toHaveAttribute('sandbox', 'allow-scripts allow-same-origin allow-forms allow-modals allow-popups');
    expect(iframe).toHaveAttribute('referrerpolicy', 'no-referrer');
    expect(iframe).not.toHaveAttribute('allow');

    const address = screen.getByText(`${NAME}.apps.example.org`);
    expect(address).toHaveAttribute('title', URL);
    const open = screen.getByRole('link', { name: 'Open in a new tab' });
    expect(open).toHaveAttribute('href', URL);
    expect(open).toHaveAttribute('target', '_blank');
    expect(open).toHaveAttribute('rel', 'noopener noreferrer');

    const close = screen.getByRole('button', { name: 'Close the panel' });
    expect(close).toHaveTextContent('Close');
    fireEvent.click(close);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('says the app is loading until its page has loaded', () => {
    renderPanel(ready());
    expect(screen.getByRole('status')).toHaveTextContent('Loading the app…');
    expect(frame()).toHaveClass('opacity-0');
    fireEvent.load(frame());
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    expect(frame()).not.toHaveClass('opacity-0');

    fireEvent.click(screen.getByRole('button', { name: 'Reload the app' }));
    expect(screen.getByRole('status')).toHaveTextContent('Loading the app…');
  });

  it('removes the app from its button, and offers none while there is no app', () => {
    const { onRemove, unmount } = renderPanel(ready());
    fireEvent.click(screen.getByRole('button', { name: 'Remove the test app' }));
    expect(onRemove).toHaveBeenCalledTimes(1);
    unmount();

    renderPanel({ kind: 'intro' });
    expect(screen.queryByRole('button', { name: 'Remove the test app' })).toBeNull();
  });

  it('reloads the app from its button', () => {
    renderPanel(ready());
    const before = frame();
    fireEvent.click(screen.getByRole('button', { name: 'Reload the app' }));
    expect(frame()).not.toBe(before);
    expect(frame()).toHaveAttribute('src', URL);
  });

  it('reloads the app by itself when a new version is ready, and only then', () => {
    const { rerender } = renderPanel(ready(100));
    const first = frame();
    rerender(ready(100));
    expect(frame()).toBe(first);
    rerender(ready(200));
    expect(frame()).not.toBe(first);
  });

  it("shows the deploy's error and a way to try again", () => {
    const { onDeploy, onRetry } = renderPanel({ kind: 'failed', message: 'npm run build failed' });
    expect(screen.getByRole('alert')).toHaveTextContent('npm run build failed');
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(onRetry).toHaveBeenCalledTimes(1);
    expect(onDeploy).not.toHaveBeenCalled();
  });

  it('says which app it shows, and its technology', () => {
    renderPanel({ kind: 'ready', ...app(), source: 'agent_run' });
    expect(screen.getByText('Written by the Spec-Driven Agent: FastAPI and Vite')).toBeInTheDocument();
  });

  it('keeps the running version usable under a quiet "Updating" line, then loads the new one', () => {
    const { rerender } = renderPanel(ready(100));
    const running = frame();
    fireEvent.load(running);

    rerender({ kind: 'starting', previous: app(100) });
    rerender({ kind: 'deploying', previous: app(100) });
    expect(frame()).toBe(running);
    expect(frame()).not.toHaveClass('opacity-0');
    expect(screen.getByRole('status')).toHaveTextContent('Updating the test app…');
    expect(screen.getByRole('status')).toHaveTextContent(
      'The current version stays online until the new one is ready.',
    );
    expect(screen.queryByRole('button', { name: 'Get a test URL' })).not.toBeInTheDocument();

    rerender({ kind: 'ready', ...app(200), source: 'agent_run' });
    expect(frame()).not.toBe(running);
    expect(screen.getByRole('status')).toHaveTextContent('Loading the app…');
    expect(screen.getByText('Written by the Spec-Driven Agent: FastAPI and Vite')).toBeInTheDocument();
  });

  it('keeps the previous version shown and usable when an update fails, with the reason and Retry', () => {
    const { rerender, onRetry } = renderPanel(ready(100));
    const running = frame();
    const message = [
      'The app needs the Python package yfinance, which test apps cannot use.',
      'ERROR: No matching distribution found for yfinance',
    ].join('\n');
    rerender({ kind: 'failed', message, previous: app(100), runId: 'r'.repeat(32) });

    expect(frame()).toBe(running);
    expect(screen.getByText('The update failed. The previous version is still running.')).toBeInTheDocument();
    const alert = screen.getByRole('alert');
    expect(alert.querySelector('p')).toHaveTextContent(
      /^The app needs the Python package yfinance, which test apps cannot use\.$/,
    );
    expect(within(alert).getByText('ERROR: No matching distribution found for yfinance').tagName).toBe('PRE');
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it("shows the deploy's warnings above the running app as a note, not an error, until dismissed", () => {
    const warnings = [API_URL_WARNING];
    const { rerender } = renderPanel(ready(), true, warnings);
    const note = screen.getByRole('note');
    expect(note).toHaveTextContent(API_URL_WARNING);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    // Above the app, not instead of it.
    expect(note.compareDocumentPosition(frame()) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

    // Checking the app again does not bring a dismissed warning back.
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss the warning' }));
    expect(screen.queryByRole('note')).not.toBeInTheDocument();
    expect(frame()).toHaveAttribute('src', URL);
    rerender(ready(), warnings);
    expect(screen.queryByRole('note')).not.toBeInTheDocument();

    // A new deploy's warnings show again.
    rerender(ready(200), [API_URL_WARNING]);
    expect(screen.getByRole('note')).toHaveTextContent(API_URL_WARNING);
  });

  it('shows no warning note when the deploy had none, nor while an update replaces the app', () => {
    const { rerender } = renderPanel(ready());
    expect(screen.queryByRole('note')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Dismiss the warning' })).not.toBeInTheDocument();
    // The warnings belong to the new version, not to the one still on screen.
    rerender({ kind: 'deploying', previous: app() }, [API_URL_WARNING]);
    expect(screen.queryByRole('note')).not.toBeInTheDocument();
  });

  it('says when the app expired, and offers a new one', () => {
    const { onDeploy } = renderPanel({ kind: 'expired' });
    expect(screen.getByText(/has expired or was removed/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Get a test URL' }));
    expect(onDeploy).toHaveBeenCalledTimes(1);
  });

  it('moves the assistant bubble aside while it is open', () => {
    const { unmount } = renderPanel({ kind: 'intro' });
    expect(panelWidth()).toBe('720px');
    unmount();
    expect(panelWidth()).toBe('');
  });
});

describe('AppPreviewPanel width', () => {
  it('is about half the window by default, and leaves the canvas its room', () => {
    expect(clampPanelWidth(1440 / 2, 1440)).toBe(720);
    expect(clampPanelWidth(5000, 1440)).toBe(1440 - 560);
    expect(clampPanelWidth(100, 1440)).toBe(400);
    expect(clampPanelWidth(1280 / 2, 1280)).toBe(640);
    // A window too narrow for both keeps the panel usable.
    expect(clampPanelWidth(450, 900)).toBe(400);
  });

  it('has an accessible resize handle with its bounds', () => {
    renderPanel(ready());
    expect(handle()).toHaveAttribute('aria-orientation', 'vertical');
    expect(handle()).toHaveAttribute('aria-valuenow', '720');
    expect(handle()).toHaveAttribute('aria-valuemin', '400');
    expect(handle()).toHaveAttribute('aria-valuemax', '880');
    expect(handle()).toHaveAttribute('tabindex', '0');
  });

  it('resizes with the arrow keys within its bounds, and keeps the width for the tab', () => {
    const { unmount } = renderPanel(ready());
    fireEvent.keyDown(handle(), { key: 'ArrowLeft' });
    expect(handle()).toHaveAttribute('aria-valuenow', '752');
    expect(panelWidth()).toBe('752px');
    fireEvent.keyDown(handle(), { key: 'End' });
    fireEvent.keyDown(handle(), { key: 'ArrowLeft' });
    expect(handle()).toHaveAttribute('aria-valuenow', '880');
    fireEvent.keyDown(handle(), { key: 'Home' });
    fireEvent.keyDown(handle(), { key: 'ArrowRight' });
    expect(handle()).toHaveAttribute('aria-valuenow', '400');
    unmount();

    renderPanel(ready());
    expect(handle()).toHaveAttribute('aria-valuenow', '400');
  });

  it('follows a drag of its left edge, with the frame unable to take the pointer meanwhile', () => {
    const { container } = render(
      <TooltipProvider>
        <AppPreviewPanel
          view={ready()}
          warnings={NO_WARNINGS}
          canDeploy
          onDeploy={vi.fn()}
          onRetry={vi.fn()}
          onRemove={vi.fn()}
          onClose={vi.fn()}
        />
      </TooltipProvider>,
    );
    const aside = container.querySelector('aside')!;
    vi.spyOn(aside, 'getBoundingClientRect').mockReturnValue({ right: 1440 } as DOMRect);
    const shield = () => container.querySelector('.cursor-col-resize.fixed');
    // jsdom's synthetic pointer is not an active pointer, so it cannot be captured.
    const capture = vi.fn();
    Object.defineProperty(handle(), 'setPointerCapture', { configurable: true, value: capture });

    expect(shield()).toBeNull();
    fireEvent.pointerDown(handle(), { button: 0, pointerId: 1, clientX: 720 });
    expect(shield()).not.toBeNull();
    expect(capture).toHaveBeenCalledWith(1);
    fireEvent.pointerMove(handle(), { pointerId: 1, clientX: 640 });
    expect(handle()).toHaveAttribute('aria-valuenow', '800');
    fireEvent.pointerUp(handle(), { pointerId: 1, clientX: 600 });
    expect(handle()).toHaveAttribute('aria-valuenow', '840');
    expect(shield()).toBeNull();
    expect(sessionStorage.getItem('besser_app_preview_width')).toBe('840');
  });

  it('stays within its bounds when the window shrinks', () => {
    renderPanel(ready());
    act(() => setWindowWidth(1280));
    expect(handle()).toHaveAttribute('aria-valuenow', '640');
    expect(handle()).toHaveAttribute('aria-valuemax', '720');
  });
});

describe('AppPreviewPanel and TestLinkDialog', () => {
  const project = createDefaultProject('Hotel', '', 'me');
  const readyStatus = (deployedAt: number) => ({
    name: NAME,
    status: 'ready',
    url: URL,
    expires: deployedAt + 604_800,
    deployed_at: deployedAt,
    error: null,
  });

  /** The shell's wiring: one `useTestLink`, read by both. */
  const Shell: React.FC = () => {
    const testLink = useTestLink(project);
    const [dialogOpen, setDialogOpen] = useState(false);
    return (
      <TooltipProvider>
        <button
          onClick={() => {
            setDialogOpen(true);
            void testLink.refresh();
          }}
        >
          open dialog
        </button>
        <AppPreviewPanel
          view={testLink.view}
          warnings={testLink.warnings}
          canDeploy
          onDeploy={() => void testLink.deploy()}
          onRetry={() => {}}
          onRemove={() => {}}
          onClose={() => {}}
        />
        <TestLinkDialog
          open={dialogOpen}
          view={testLink.view}
          warnings={testLink.warnings}
          lifetimeHours={testLink.lifetimeHours}
          removing={testLink.removing}
          onOpenChange={setDialogOpen}
          onDeploy={() => void testLink.deploy()}
          onRetry={() => {}}
          onRemove={() => void testLink.remove()}
        />
      </TooltipProvider>
    );
  };

  beforeEach(() => {
    vi.useFakeTimers();
    localStorage.clear();
    Object.values(api).forEach((fn) => fn.mockReset());
  });
  afterEach(() => vi.useRealTimers());

  it('shows one deploy: started from the panel, followed in the dialog, ready in both', async () => {
    api.createTestApp.mockResolvedValue({
      name: NAME,
      key: 'k'.repeat(64),
      url: URL,
      status: 'deploying',
      lifetime_hours: 168,
      warnings: [],
    });
    api.getTestAppStatus.mockResolvedValue(readyStatus(1_799_395_200));
    render(<Shell />);

    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Get a test URL' })));
    // The poll is due, so opening the dialog does not ask again; both show the same deploy.
    fireEvent.click(screen.getByText('open dialog'));
    // The open dialog hides the rest of the page from the accessibility tree.
    expect(screen.getAllByRole('status', { hidden: true }).map((node) => node.textContent)).toEqual([
      expect.stringContaining('Deploying the web app…'),
      expect.stringContaining('Deploying the web app…'),
    ]);

    await act(() => vi.advanceTimersByTimeAsync(TEST_LINK_POLL_MS));
    expect(frame()).toHaveAttribute('src', URL);
    expect(screen.getByRole('link', { name: 'Open app' })).toHaveAttribute('href', URL);
    expect(api.createTestApp).toHaveBeenCalledTimes(1);
  });

  it('keeps the app running in the panel when the dialog opens and checks it', async () => {
    setProjectTestApp(project.id, { name: NAME, key: 'k'.repeat(64), url: URL, source: 'generator' });
    api.getTestAppStatus.mockResolvedValueOnce(readyStatus(100));
    render(<Shell />);
    await act(async () => fireEvent.click(screen.getByText('open dialog')));
    const running = frame();

    // The dialog opens again while the status is on its way: the panel keeps the same app.
    let answer: (value: unknown) => void = () => {};
    api.getTestAppStatus.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
    fireEvent.click(screen.getByText('open dialog'));
    expect(frame()).toBe(running);
    await act(async () => answer(readyStatus(100)));
    expect(frame()).toBe(running);

    // A deploy made elsewhere (another tab) is a new version: the panel loads it.
    api.getTestAppStatus.mockResolvedValueOnce(readyStatus(200));
    await act(async () => fireEvent.click(screen.getByText('open dialog')));
    expect(frame()).not.toBe(running);
  });
});

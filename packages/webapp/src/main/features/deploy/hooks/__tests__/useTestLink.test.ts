/**
 * One test app per project: the first deploy creates it and keeps its name and
 * key, later deploys replace it with that key, and an app the host no longer
 * has is forgotten. The app is the generator's or a Spec-Driven Agent run's;
 * while a replacement is built, and after it failed, the running version stays
 * on screen. Analytics never carry the app's name, link or key.
 */
import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const captureEvent = vi.hoisted(() => vi.fn());
const api = vi.hoisted(() => ({
  createTestApp: vi.fn(),
  redeployTestApp: vi.fn(),
  createTestAppFromRun: vi.fn(),
  redeployTestAppFromRun: vi.fn(),
  getTestAppStatus: vi.fn(),
  removeTestApp: vi.fn(),
}));

vi.mock('../../../../shared/services/analytics/lazy-analytics', () => ({ captureEvent }));
vi.mock('../../../../shared/api/appHost', () => api);
vi.mock('../../../../shared/api/github', () => ({ isAppHostAvailable: () => Promise.resolve(true) }));

import { ApiError } from '../../../../shared/api/api-client';
import { getProjectTestApp, setProjectTestApp } from '../../../../shared/services/storage/testAppStorage';
import { createDefaultProject } from '../../../../shared/types/project';
import { TEST_LINK_POLL_MS, shouldDeployRun, useTestLink } from '../useTestLink';

const project = createDefaultProject('Shop', '', 'me');
const KEY = 'k'.repeat(64);
const NAME = 'abc123def456';
const URL = `https://${NAME}.apps.example.org`;
const RUN_ID = '0123456789abcdef0123456789abcdef';
const STORED = { name: NAME, key: KEY, url: URL, source: 'generator' as const };
const deployAnswer = { name: NAME, key: KEY, url: URL, status: 'deploying', lifetime_hours: 168, warnings: [] };
const API_URL_WARNING =
  "The app's pages may not reach its backend on the test link, because the frontend never reads VITE_API_URL. " +
  'Ask the agent to read the API address from VITE_API_URL.';
/** BESSER `app_host._AGENT_LEFT_OUT`: a project whose GUI uses an agent is deployed without it. */
const AGENT_WARNING =
  'The app is online without its agent: test apps have no internet access, and an agent needs to reach its ' +
  "LLM provider. The agent's chat will not answer.";
const ready = {
  name: NAME,
  status: 'ready',
  url: URL,
  expires: 1_800_000_000,
  deployed_at: 1_799_395_200,
  error: null,
};
const running = { url: URL, expires: ready.expires, deployedAt: ready.deployed_at, source: 'generator' };

const events = () => captureEvent.mock.calls as [string, Record<string, unknown>][];
const testLinkEvents = () => events().filter(([event]) => event.startsWith('test_link_'));

const renderTestLink = () => renderHook(() => useTestLink(project));
const tick = () => act(() => vi.advanceTimersByTimeAsync(TEST_LINK_POLL_MS));

/** A project whose generator app is ready and on screen. */
const renderWithRunningApp = async () => {
  setProjectTestApp(project.id, STORED);
  api.getTestAppStatus.mockResolvedValueOnce(ready);
  const hook = renderTestLink();
  await act(() => hook.result.current.refresh());
  expect(hook.result.current.view).toEqual({ kind: 'ready', ...running });
  return hook;
};

beforeEach(() => {
  vi.useFakeTimers();
  localStorage.clear();
  captureEvent.mockClear();
  Object.values(api).forEach((fn) => fn.mockReset());
});
afterEach(() => vi.useRealTimers());

describe('useTestLink', () => {
  it('creates the app on the first deploy, keeps its name and key, and polls until it is ready', async () => {
    api.createTestApp.mockResolvedValue(deployAnswer);
    api.getTestAppStatus
      .mockResolvedValueOnce({ ...ready, status: 'deploying', url: null, expires: null })
      .mockResolvedValue(ready);
    const { result } = renderTestLink();

    await act(() => result.current.deploy());
    expect(api.createTestApp).toHaveBeenCalledTimes(1);
    expect(api.redeployTestApp).not.toHaveBeenCalled();
    expect(api.createTestApp.mock.calls[0][0]).toMatchObject({ name: 'Shop', id: project.id });
    expect(getProjectTestApp(project.id)).toEqual(STORED);
    expect(result.current.appSource).toBe('generator');
    expect(result.current.view).toEqual({ kind: 'deploying' });
    expect(result.current.lifetimeHours).toBe(168);

    await tick();
    expect(result.current.view).toEqual({ kind: 'deploying' });
    await tick();
    expect(api.getTestAppStatus).toHaveBeenLastCalledWith(NAME, KEY);
    expect(result.current.view).toEqual({ kind: 'ready', ...running });

    expect(testLinkEvents().map(([event]) => event)).toEqual([
      'test_link_deploy_started',
      'test_link_deploy_succeeded',
    ]);
    for (const [, properties] of testLinkEvents()) {
      const text = JSON.stringify(properties);
      expect(text).not.toContain(KEY);
      expect(text).not.toContain(NAME);
    }
    expect(testLinkEvents()[1][1]).toMatchObject({ is_redeployment: false, source: 'generator', automatic: false });
  });

  it("keeps a project deploy's warnings, such as an agent left out, for the app it shows", async () => {
    api.createTestApp.mockResolvedValue({ ...deployAnswer, warnings: [AGENT_WARNING] });
    api.getTestAppStatus.mockResolvedValue(ready);
    const { result } = renderTestLink();

    await act(() => result.current.deploy());
    expect(result.current.warnings).toEqual([AGENT_WARNING]);
    await tick();
    expect(result.current.view).toEqual({ kind: 'ready', ...running });
    expect(result.current.warnings).toEqual([AGENT_WARNING]);
  });

  it('replaces the stored app with PUT and its key on a later deploy', async () => {
    setProjectTestApp(project.id, STORED);
    api.redeployTestApp.mockResolvedValue(deployAnswer);
    const { result } = renderTestLink();

    await act(() => result.current.deploy());
    expect(api.createTestApp).not.toHaveBeenCalled();
    expect(api.redeployTestApp).toHaveBeenCalledWith(NAME, KEY, expect.objectContaining({ id: project.id }));
    expect(testLinkEvents()[0]).toEqual([
      'test_link_deploy_started',
      { is_redeployment: true, source: 'generator', automatic: false },
    ]);
  });

  it('does not poll the old app while the replacement request is on its way', async () => {
    setProjectTestApp(project.id, STORED);
    let answer: (value: unknown) => void = () => {};
    api.redeployTestApp.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    const { result } = renderTestLink();

    let deploying: Promise<void> = Promise.resolve();
    act(() => {
      deploying = result.current.deploy();
    });
    await tick();
    expect(result.current.view).toEqual({ kind: 'starting' });
    expect(api.getTestAppStatus).not.toHaveBeenCalled();
    await act(async () => {
      answer(deployAnswer);
      await deploying;
    });
    expect(result.current.view).toEqual({ kind: 'deploying' });
  });

  it("forgets the app on the backend's own key refusal, not on any other 403", async () => {
    setProjectTestApp(project.id, STORED);
    const { result } = renderTestLink();

    // A proxy in front of the backend: it says nothing about the key.
    api.getTestAppStatus.mockRejectedValueOnce(new ApiError(403, 'Forbidden'));
    await act(() => result.current.refresh());
    expect(getProjectTestApp(project.id)).toEqual(STORED);

    const refusal = 'Missing or wrong key for this app.';
    api.getTestAppStatus.mockRejectedValueOnce(new ApiError(403, refusal, refusal));
    await act(() => result.current.refresh());
    expect(getProjectTestApp(project.id)).toBeNull();
  });

  it('forgets an app that expired or was removed', async () => {
    setProjectTestApp(project.id, STORED);
    api.getTestAppStatus.mockResolvedValue({
      name: NAME,
      status: 'not_found',
      url: null,
      expires: null,
      deployed_at: null,
      error: null,
    });
    const { result } = renderTestLink();
    expect(result.current.appSource).toBe('generator');

    await act(() => result.current.refresh());
    expect(result.current.view).toEqual({ kind: 'expired' });
    expect(getProjectTestApp(project.id)).toBeNull();
    expect(result.current.appSource).toBeNull();

    // The next deploy is a new app.
    api.createTestApp.mockResolvedValue(deployAnswer);
    await act(() => result.current.deploy());
    expect(api.createTestApp).toHaveBeenCalledTimes(1);
  });

  it("shows the app host's reason when the build fails, and counts it as a failed deploy", async () => {
    api.createTestApp.mockResolvedValue(deployAnswer);
    api.getTestAppStatus.mockResolvedValue({
      ...ready,
      status: 'failed',
      url: null,
      expires: null,
      error: 'npm run build failed',
    });
    const { result } = renderTestLink();

    await act(() => result.current.deploy());
    await tick();
    expect(result.current.view).toEqual({ kind: 'failed', message: 'npm run build failed' });
    expect(testLinkEvents()[1]).toEqual([
      'test_link_deploy_failed',
      expect.objectContaining({ stage: 'build', is_redeployment: false }),
    ]);
    // Still stored: trying again replaces the same app.
    expect(getProjectTestApp(project.id)?.name).toBe(NAME);
  });

  it("shows the backend's reason when it refuses the deploy", async () => {
    api.createTestApp.mockRejectedValue(
      new ApiError(
        400,
        'This web app includes agents, which cannot run behind a test link.',
        'This web app includes agents, which cannot run behind a test link.',
      ),
    );
    const { result } = renderTestLink();

    await act(() => result.current.deploy());
    expect(result.current.view).toEqual({
      kind: 'failed',
      message: 'This web app includes agents, which cannot run behind a test link.',
    });
    expect(getProjectTestApp(project.id)).toBeNull();
    expect(testLinkEvents()[1]).toEqual([
      'test_link_deploy_failed',
      expect.objectContaining({ stage: 'request', http_status: 400, error_type: 'ApiError' }),
    ]);
    expect(JSON.stringify(testLinkEvents()[1][1])).not.toContain('agents');
  });

  it('removes the app and forgets it', async () => {
    setProjectTestApp(project.id, STORED);
    api.removeTestApp.mockResolvedValue(undefined);
    const { result } = renderTestLink();

    await act(() => result.current.remove());
    expect(api.removeTestApp).toHaveBeenCalledWith(NAME, KEY);
    expect(getProjectTestApp(project.id)).toBeNull();
    expect(result.current.appSource).toBeNull();
    expect(result.current.view).toEqual({ kind: 'intro' });
    expect(testLinkEvents()).toEqual([['test_link_removed', {}]]);
  });

  describe("a Spec-Driven Agent run's app", () => {
    it('creates the app from the run with POST on the first deploy, and says the agent wrote it', async () => {
      api.createTestAppFromRun.mockResolvedValue(deployAnswer);
      api.getTestAppStatus.mockResolvedValue(ready);
      const { result } = renderTestLink();

      await act(() => result.current.deployRun(RUN_ID));
      expect(api.createTestAppFromRun).toHaveBeenCalledWith(RUN_ID);
      expect(api.redeployTestAppFromRun).not.toHaveBeenCalled();
      expect(api.createTestApp).not.toHaveBeenCalled();
      expect(getProjectTestApp(project.id)).toEqual({ ...STORED, source: 'agent_run' });
      expect(result.current.appSource).toBe('agent_run');

      await tick();
      expect(result.current.view).toEqual({ kind: 'ready', ...running, source: 'agent_run' });
      expect(testLinkEvents()).toEqual([
        ['test_link_deploy_started', { is_redeployment: false, source: 'agent_run', automatic: false }],
        ['test_link_deploy_succeeded', expect.objectContaining({ source: 'agent_run', automatic: false })],
      ]);
      expect(JSON.stringify(testLinkEvents())).not.toContain(RUN_ID);
    });

    it("replaces the stored app with PUT, its name and key; it is the agent's once the new version is ready", async () => {
      setProjectTestApp(project.id, STORED);
      api.redeployTestAppFromRun.mockResolvedValue(deployAnswer);
      api.getTestAppStatus.mockResolvedValue(ready);
      const { result } = renderTestLink();

      await act(() => result.current.deployRun(RUN_ID, { automatic: true }));
      expect(api.redeployTestAppFromRun).toHaveBeenCalledWith(NAME, KEY, RUN_ID);
      expect(api.createTestAppFromRun).not.toHaveBeenCalled();
      // The generator's version still runs until the new one is ready.
      expect(getProjectTestApp(project.id)?.source).toBe('generator');

      await tick();
      expect(getProjectTestApp(project.id)?.source).toBe('agent_run');
      expect(result.current.appSource).toBe('agent_run');
      expect(testLinkEvents()).toEqual([
        ['test_link_deploy_started', { is_redeployment: true, source: 'agent_run', automatic: true }],
        [
          'test_link_deploy_succeeded',
          expect.objectContaining({ is_redeployment: true, source: 'agent_run', automatic: true }),
        ],
      ]);
    });

    it('never creates a new public link by itself when the stored app has expired on the app host', async () => {
      // As the shell does it after a reload: the stored app is checked first, and has gone.
      setProjectTestApp(project.id, STORED);
      api.getTestAppStatus.mockResolvedValue({ name: NAME, status: 'not_found' });
      const { result } = renderTestLink();
      await act(() => result.current.refresh());
      expect(getProjectTestApp(project.id)).toBeNull();

      await act(() => result.current.deployRun(RUN_ID, { automatic: true }));
      expect(api.createTestAppFromRun).not.toHaveBeenCalled();
      expect(api.redeployTestAppFromRun).not.toHaveBeenCalled();
      expect(result.current.view).toEqual({ kind: 'expired' });
    });

    it('keeps the running version on screen during the update, then shows the new one', async () => {
      const { result } = await renderWithRunningApp();

      api.redeployTestAppFromRun.mockResolvedValue(deployAnswer);
      api.getTestAppStatus.mockResolvedValueOnce({ ...ready, status: 'deploying' });
      await act(() => result.current.deployRun(RUN_ID, { automatic: true }));
      expect(result.current.view).toEqual({ kind: 'deploying', previous: running });
      await tick();
      expect(result.current.view).toEqual({ kind: 'deploying', previous: running });

      api.getTestAppStatus.mockResolvedValueOnce({ ...ready, deployed_at: ready.deployed_at + 60 });
      await tick();
      expect(result.current.view).toEqual({
        kind: 'ready',
        ...running,
        deployedAt: ready.deployed_at + 60,
        source: 'agent_run',
      });
    });

    it('keeps the previous version shown when the update fails, with the reason and the run to retry', async () => {
      const { result } = await renderWithRunningApp();

      const error = [
        'The app needs the Python package yfinance, which test apps cannot use.',
        'Traceback (most recent call last):',
        '  File "main_api.py", line 3',
      ].join('\n');
      api.redeployTestAppFromRun.mockResolvedValue(deployAnswer);
      api.getTestAppStatus.mockResolvedValueOnce({
        ...ready,
        status: 'failed',
        url: null,
        expires: null,
        deployed_at: null,
        error,
      });
      await act(() => result.current.deployRun(RUN_ID, { automatic: true }));
      await tick();
      expect(result.current.view).toEqual({ kind: 'failed', message: error, runId: RUN_ID, previous: running });
      // What runs is still the generator's app.
      expect(result.current.appSource).toBe('generator');
      expect(testLinkEvents()[1]).toEqual([
        'test_link_deploy_failed',
        expect.objectContaining({ stage: 'build', source: 'agent_run', automatic: true }),
      ]);
      expect(JSON.stringify(testLinkEvents())).not.toContain('yfinance');

      // Opening the dialog again checks the app without taking the running version off screen.
      api.getTestAppStatus.mockResolvedValueOnce({ ...ready, status: 'failed', error });
      await act(() => result.current.refresh());
      expect(result.current.view).toMatchObject({ kind: 'failed', previous: running });
    });

    it("keeps the deploy's warnings for the app it shows, and clears them on the next deploy", async () => {
      api.createTestAppFromRun.mockResolvedValue({ ...deployAnswer, warnings: [API_URL_WARNING] });
      api.getTestAppStatus.mockResolvedValue(ready);
      const { result } = renderTestLink();
      expect(result.current.warnings).toEqual([]);

      await act(() => result.current.deployRun(RUN_ID));
      expect(result.current.warnings).toEqual([API_URL_WARNING]);
      await tick();
      expect(result.current.view).toMatchObject({ kind: 'ready', source: 'agent_run' });
      // Checking the app again (the dialog or the panel opens) keeps them.
      await act(() => result.current.refresh());
      expect(result.current.warnings).toEqual([API_URL_WARNING]);

      // The next deploy clears them as soon as it starts, and its own answer has none.
      let answer: (value: unknown) => void = () => {};
      api.redeployTestApp.mockReturnValue(new Promise((resolve) => (answer = resolve)));
      let deploying: Promise<void> = Promise.resolve();
      act(() => {
        deploying = result.current.deploy();
      });
      expect(result.current.warnings).toEqual([]);
      await act(async () => {
        answer(deployAnswer);
        await deploying;
      });
      expect(result.current.warnings).toEqual([]);
    });

    it('clears the warnings when a deploy is refused', async () => {
      setProjectTestApp(project.id, STORED);
      api.redeployTestAppFromRun
        .mockResolvedValueOnce({ ...deployAnswer, warnings: [API_URL_WARNING] })
        .mockRejectedValueOnce(new ApiError(503, 'The app host is busy.', 'The app host is busy.'));
      const { result } = renderTestLink();

      await act(() => result.current.deployRun(RUN_ID));
      expect(result.current.warnings).toEqual([API_URL_WARNING]);
      await act(() => result.current.deployRun(RUN_ID));
      expect(result.current.view).toMatchObject({ kind: 'failed', message: 'The app host is busy.' });
      expect(result.current.warnings).toEqual([]);
    });

    it('keeps the previous version shown when the backend refuses the run, with its reason', async () => {
      const { result } = await renderWithRunningApp();

      const gone = "This run's files are no longer on the server: a run is kept for a limited time after it ends.";
      api.redeployTestAppFromRun.mockRejectedValue(new ApiError(404, gone, gone));
      await act(() => result.current.deployRun(RUN_ID));
      expect(result.current.view).toEqual({ kind: 'failed', message: gone, runId: RUN_ID, previous: running });
      expect(getProjectTestApp(project.id)).toEqual(STORED);
    });
  });
});

describe('useTestLink: switching project', () => {
  const other = createDefaultProject('Blog', '', 'me');
  const OTHER = { name: 'zzz999yyy888', key: 'q'.repeat(64), url: 'https://zzz999yyy888.apps.example.org', source: 'generator' as const };
  const otherReady = { ...ready, name: OTHER.name, url: OTHER.url };
  const otherRunning = { ...running, url: OTHER.url };

  const renderSwitchable = (previewOpen: boolean) =>
    renderHook(({ current }) => useTestLink(current, { previewOpen }), {
      initialProps: { current: project },
    });

  it("shows the new project's app in the open preview panel, not \"Get a test link\"", async () => {
    setProjectTestApp(other.id, OTHER);
    api.getTestAppStatus.mockResolvedValue(otherReady);
    const hook = renderSwitchable(true);
    expect(hook.result.current.view).toEqual({ kind: 'intro' });

    await act(async () => hook.rerender({ current: other }));

    expect(api.getTestAppStatus).toHaveBeenCalledWith(OTHER.name, OTHER.key);
    expect(hook.result.current.view).toEqual({ kind: 'ready', ...otherRunning });
  });

  it("does so while the previous project's app is still being deployed", async () => {
    setProjectTestApp(other.id, OTHER);
    api.createTestApp.mockResolvedValue(deployAnswer);
    api.getTestAppStatus.mockResolvedValue(otherReady);
    const hook = renderSwitchable(true);
    await act(() => hook.result.current.deploy());
    expect(hook.result.current.view).toEqual({ kind: 'deploying' });

    await act(async () => hook.rerender({ current: other }));

    expect(api.getTestAppStatus).toHaveBeenCalledWith(OTHER.name, OTHER.key);
    expect(hook.result.current.view).toEqual({ kind: 'ready', ...otherRunning });
  });

  it('asks for nothing while the preview panel is closed', async () => {
    setProjectTestApp(other.id, OTHER);
    const hook = renderSwitchable(false);

    await act(async () => hook.rerender({ current: other }));

    expect(api.getTestAppStatus).not.toHaveBeenCalled();
    expect(hook.result.current.view).toEqual({ kind: 'intro' });
  });

  it("keeps the new project's app on screen when the previous project's removal finishes after the switch", async () => {
    setProjectTestApp(project.id, STORED);
    setProjectTestApp(other.id, OTHER);
    let removed: (value: unknown) => void = () => {};
    api.removeTestApp.mockReturnValue(new Promise((resolve) => (removed = resolve)));
    const hook = renderSwitchable(false);

    let removing: Promise<void> = Promise.resolve();
    act(() => {
      removing = hook.result.current.remove();
    });
    await act(async () => hook.rerender({ current: other }));
    api.getTestAppStatus.mockResolvedValueOnce(otherReady);
    await act(() => hook.result.current.refresh());
    expect(hook.result.current.view).toEqual({ kind: 'ready', ...otherRunning });

    await act(async () => {
      removed(undefined);
      await removing;
    });

    expect(getProjectTestApp(project.id)).toBeNull();
    expect(hook.result.current.view).toEqual({ kind: 'ready', ...otherRunning });
  });
});

describe('shouldDeployRun', () => {
  const open = { projectId: 'p1', hasApp: true };
  const finished = { automatic: true, clean: true, projectId: 'p1' };

  it('updates the existing test app by itself after a clean run of the open project', () => {
    expect(shouldDeployRun(finished, open)).toBe(true);
  });

  it('never creates the first test app by itself: that public link comes from a click', () => {
    expect(shouldDeployRun(finished, { ...open, hasApp: false })).toBe(false);
    expect(shouldDeployRun({ automatic: false, clean: true }, { ...open, hasApp: false })).toBe(true);
  });

  it('does not update by itself after a run with blockers or an incomplete run, but does on a click', () => {
    expect(shouldDeployRun({ ...finished, clean: false }, open)).toBe(false);
    expect(shouldDeployRun({ automatic: false, clean: false }, open)).toBe(true);
  });

  it("does not update another project's app", () => {
    expect(shouldDeployRun({ ...finished, projectId: 'p2' }, open)).toBe(false);
    expect(shouldDeployRun({ ...finished, projectId: undefined }, open)).toBe(false);
  });
});

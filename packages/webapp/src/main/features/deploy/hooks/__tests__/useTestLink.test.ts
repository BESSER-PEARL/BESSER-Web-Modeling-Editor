/**
 * One test app per project: the first deploy creates it and keeps its name and
 * key, later deploys replace it with that key, and an app the host no longer
 * has is forgotten. Analytics never carry the app's name, link or key.
 */
import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const captureEvent = vi.hoisted(() => vi.fn());
const api = vi.hoisted(() => ({
  createTestApp: vi.fn(),
  redeployTestApp: vi.fn(),
  getTestAppStatus: vi.fn(),
  removeTestApp: vi.fn(),
}));

vi.mock('../../../../shared/services/analytics/lazy-analytics', () => ({ captureEvent }));
vi.mock('../../../../shared/api/appHost', () => api);
vi.mock('../../../../shared/api/github', () => ({ isAppHostAvailable: () => Promise.resolve(true) }));

import { ApiError } from '../../../../shared/api/api-client';
import { getProjectTestApp, setProjectTestApp } from '../../../../shared/services/storage/testAppStorage';
import { createDefaultProject } from '../../../../shared/types/project';
import { TEST_LINK_POLL_MS, useTestLink } from '../useTestLink';

const project = createDefaultProject('Shop', '', 'me');
const KEY = 'k'.repeat(64);
const NAME = 'abc123def456';
const URL = `https://${NAME}.apps.example.org`;
const deployAnswer = { name: NAME, key: KEY, url: URL, status: 'deploying', lifetime_hours: 168 };
const ready = {
  name: NAME,
  status: 'ready',
  url: URL,
  expires: 1_800_000_000,
  deployed_at: 1_799_395_200,
  error: null,
};

const events = () => captureEvent.mock.calls as [string, Record<string, unknown>][];
const testLinkEvents = () => events().filter(([event]) => event.startsWith('test_link_'));

const renderTestLink = () => renderHook(() => useTestLink(project));
const tick = () => act(() => vi.advanceTimersByTimeAsync(TEST_LINK_POLL_MS));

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
    expect(getProjectTestApp(project.id)).toEqual({ name: NAME, key: KEY, url: URL });
    expect(result.current.view).toEqual({ kind: 'deploying' });
    expect(result.current.lifetimeHours).toBe(168);

    await tick();
    expect(result.current.view).toEqual({ kind: 'deploying' });
    await tick();
    expect(api.getTestAppStatus).toHaveBeenLastCalledWith(NAME, KEY);
    expect(result.current.view).toEqual({ kind: 'ready', url: URL, expires: ready.expires });

    expect(testLinkEvents().map(([event]) => event)).toEqual([
      'test_link_deploy_started',
      'test_link_deploy_succeeded',
    ]);
    for (const [, properties] of testLinkEvents()) {
      const text = JSON.stringify(properties);
      expect(text).not.toContain(KEY);
      expect(text).not.toContain(NAME);
    }
    expect(testLinkEvents()[1][1]).toMatchObject({ is_redeployment: false });
  });

  it('replaces the stored app with PUT and its key on a later deploy', async () => {
    setProjectTestApp(project.id, { name: NAME, key: KEY, url: URL });
    api.redeployTestApp.mockResolvedValue(deployAnswer);
    const { result } = renderTestLink();

    await act(() => result.current.deploy());
    expect(api.createTestApp).not.toHaveBeenCalled();
    expect(api.redeployTestApp).toHaveBeenCalledWith(NAME, KEY, expect.objectContaining({ id: project.id }));
    expect(testLinkEvents()[0]).toEqual(['test_link_deploy_started', { is_redeployment: true }]);
  });

  it('does not poll the old app while the replacement request is on its way', async () => {
    setProjectTestApp(project.id, { name: NAME, key: KEY, url: URL });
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

  it('forgets an app that expired or was removed', async () => {
    setProjectTestApp(project.id, { name: NAME, key: KEY, url: URL });
    api.getTestAppStatus.mockResolvedValue({
      name: NAME,
      status: 'not_found',
      url: null,
      expires: null,
      deployed_at: null,
      error: null,
    });
    const { result } = renderTestLink();

    await act(() => result.current.refresh());
    expect(result.current.view).toEqual({ kind: 'expired' });
    expect(getProjectTestApp(project.id)).toBeNull();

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
    setProjectTestApp(project.id, { name: NAME, key: KEY, url: URL });
    api.removeTestApp.mockResolvedValue(undefined);
    const { result } = renderTestLink();

    await act(() => result.current.remove());
    expect(api.removeTestApp).toHaveBeenCalledWith(NAME, KEY);
    expect(getProjectTestApp(project.id)).toBeNull();
    expect(result.current.view).toEqual({ kind: 'intro' });
    expect(testLinkEvents()).toEqual([['test_link_removed', {}]]);
  });
});

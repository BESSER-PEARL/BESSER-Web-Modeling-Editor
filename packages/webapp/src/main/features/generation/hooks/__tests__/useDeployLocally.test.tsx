/**
 * A failed local deploy turns its loading toast into an error toast: plain words, the technical text under "Details".
 * The caught error must reach Sentry like any other reported failure (4xx answers stay toast-only).
 */
import { act, render, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { toast } from 'react-toastify';
import type { BesserEditor } from '@besser/wme';

import { useDeployLocally } from '../useDeployLocally';
import { deployApp } from '../../../../shared/api/generation';
import { validateDiagram } from '../../../../shared/services/validation/validateDiagram';
import { ApiError } from '../../../../shared/api/api-client';
import { globalConfirm } from '../../../../shared/services/confirm/globalConfirm';

const captureException = vi.fn();
const captureEvent = vi.hoisted(() => vi.fn());

vi.mock('react-toastify', () => ({
  toast: { error: vi.fn(), loading: vi.fn(() => 'deploy-toast'), update: vi.fn() },
}));
vi.mock('../../../../shared/services/analytics/lazy-analytics', () => ({
  getSentry: () => ({ captureException }),
  captureEvent,
}));
vi.mock('../../../../shared/services/validation/validateDiagram', () => ({
  validateDiagram: vi.fn(async () => ({ isValid: true })),
}));
vi.mock('../../../../shared/api/generation', () => ({ deployApp: vi.fn() }));
vi.mock('../../../../shared/services/confirm/globalConfirm', () => ({ globalConfirm: vi.fn() }));

const editor = { model: { type: 'ClassDiagram', elements: {} } } as unknown as BesserEditor;

const deploy = async () => {
  const { result } = renderHook(() => useDeployLocally());
  await act(async () => {
    await result.current(editor, 'django', 'Shop');
  });
};

beforeEach(() => {
  vi.mocked(toast.update).mockClear();
  vi.mocked(toast.error).mockClear();
  captureException.mockClear();
  captureEvent.mockClear();
});

const deployEvents = () => captureEvent.mock.calls.filter(([event]) => event.startsWith('local_deploy_'));

describe('useDeployLocally analytics', () => {
  it('reports a finished deploy with its duration', async () => {
    vi.mocked(deployApp).mockResolvedValueOnce(undefined as never);
    await deploy();
    expect(deployEvents()).toEqual([['local_deploy_succeeded', { duration_ms: expect.any(Number) }]]);
  });

  it("reports a failed deploy with the error's kind and status, never its detail", async () => {
    vi.mocked(deployApp).mockRejectedValueOnce(new ApiError(500, 'Request failed', 'docker compose up failed'));
    await deploy();
    expect(deployEvents()).toEqual([
      [
        'local_deploy_failed',
        { duration_ms: expect.any(Number), error_type: 'ApiError', http_status: 500, network_error: false },
      ],
    ]);
  });

  it('blocks on an invalid model as a validation refusal', async () => {
    vi.mocked(validateDiagram).mockResolvedValueOnce({ isValid: false, errors: ['Class has no name'] } as never);
    await deploy();
    expect(deployEvents()).toEqual([['local_deploy_blocked', { generator_type: 'django', reason: 'validation' }]]);
  });

  it('adds no message of its own when the check refuses the model: the check has shown the reason', async () => {
    vi.mocked(validateDiagram).mockResolvedValueOnce({ isValid: false, errors: ['Class has no name'] } as never);
    await deploy();
    expect(toast.error).not.toHaveBeenCalled();
  });

  it('blocks on a validation request that failed as a request failure, not an invalid model', async () => {
    vi.mocked(validateDiagram).mockResolvedValueOnce({
      isValid: false,
      errors: ['Validation timed out'],
      failure: new DOMException('timed out', 'TimeoutError'),
    } as never);
    await deploy();
    expect(deployEvents()).toEqual([['local_deploy_blocked', { generator_type: 'django', reason: 'request' }]]);
  });
});

describe('useDeployLocally with validation warnings', () => {
  it('does not deploy when the user chooses to fix the warnings first', async () => {
    vi.mocked(deployApp).mockClear();
    vi.mocked(validateDiagram).mockResolvedValueOnce({ isValid: true, errors: [], warnings: ['A is unused'] } as never);
    vi.mocked(globalConfirm).mockResolvedValueOnce(false);
    await deploy();
    expect(deployApp).not.toHaveBeenCalled();
    expect(deployEvents()).toEqual([['local_deploy_blocked', { generator_type: 'django', reason: 'warnings_declined' }]]);
  });

  it('deploys when the user chooses to go ahead', async () => {
    vi.mocked(deployApp).mockClear();
    vi.mocked(validateDiagram).mockResolvedValueOnce({ isValid: true, errors: [], warnings: ['A is unused'] } as never);
    vi.mocked(globalConfirm).mockResolvedValueOnce(true);
    vi.mocked(deployApp).mockResolvedValueOnce(undefined as never);
    await deploy();
    expect(deployApp).toHaveBeenCalledTimes(1);
  });
});

describe('useDeployLocally account', () => {
  const PASSWORD = 'k3-Example-Pw';
  /** The success message as the user sees it, and the options of its toast. */
  const success = () => {
    const [, options] = vi.mocked(toast.update).mock.calls[0];
    const { container } = render(<>{options!.render as ReactNode}</>);
    return { options: options!, text: container.textContent };
  };

  it('shows the user name and the password until the message is closed', async () => {
    vi.mocked(deployApp).mockResolvedValueOnce({ admin_username: 'admin', admin_password: PASSWORD });
    await deploy();
    const { options, text } = success();
    expect(text).toContain('User name: admin');
    expect(text).toContain(`Password: ${PASSWORD}`);
    expect(options).toMatchObject({ type: 'success', autoClose: false, closeButton: true });
    // Without it the password cannot be selected while the deploy dialog is open.
    expect(options.style).toEqual({ pointerEvents: 'auto' });
  });

  it.each([
    ['an empty answer', undefined],
    ['an answer without an account', { status: 'deployed', project_name: 'shop' }],
  ])('leaves the account out for an older backend: %s', async (_name, answer) => {
    vi.mocked(deployApp).mockResolvedValueOnce(answer as never);
    await deploy();
    const { options, text } = success();
    expect(text).toMatch(/http:\/\/localhost:8000\/admin$/);
    expect(options.autoClose).toBe(5000);
  });

  it('keeps the password out of analytics, Sentry, the console and the browser storage', async () => {
    const consoles = (['log', 'info', 'warn', 'error', 'debug'] as const).map((level) => vi.spyOn(console, level));
    const setItem = vi.spyOn(Storage.prototype, 'setItem');
    vi.mocked(deployApp).mockResolvedValueOnce({ admin_username: 'admin', admin_password: PASSWORD });
    await deploy();
    const calls = [captureEvent, captureException, setItem, ...consoles].flatMap((spy) => spy.mock.calls);
    expect(deployEvents()).toHaveLength(1);
    expect(JSON.stringify(calls)).not.toContain(PASSWORD);
    [setItem, ...consoles].forEach((spy) => spy.mockRestore());
  });
});

describe('useDeployLocally failures', () => {
  /** The loading toast, turned into the error: it can be closed, and stays long enough to open the details. */
  const errorToast = (render: unknown) => ['deploy-toast', { render, type: 'error', isLoading: false, autoClose: 12000, closeButton: true }];
  const plain = (message: RegExp, details: string) => expect.objectContaining({ props: { message: expect.stringMatching(message), details } });

  it.each([
    ['a 500', new ApiError(500, 'Request failed', 'docker compose up failed'), /^Something went wrong on the server\. Try again/, 'docker compose up failed', true],
    ['a 422 without a detail', new ApiError(422, 'Unprocessable'), /^The server could not use this model/, 'HTTP 422', false],
    ['a refusal', new ApiError(403, 'Forbidden', 'Docker deployment is disabled'), /^The server refused this request\. Open Details/, 'Docker deployment is disabled', false],
    ['any other error', new Error('Unexpected end of JSON input'), /^Something went wrong on the server/, 'Unexpected end of JSON input', true],
  ])('explains %s in plain words, with the technical text under Details', async (_name, error, message, details, toSentry) => {
    vi.mocked(deployApp).mockRejectedValueOnce(error);
    await deploy();

    expect(vi.mocked(toast.update).mock.calls).toEqual([errorToast(plain(message, details))]);
    expect(toast.error).not.toHaveBeenCalled();
    if (toSentry) expect(captureException).toHaveBeenCalledWith(error, { tags: { handled: 'reportError' } });
    else expect(captureException).not.toHaveBeenCalled();
  });

  it.each([
    ['a stopped server', new TypeError('Failed to fetch'), /^Couldn.t reach the server\. Check your connection and try again\.$/],
    ['a time-out', new DOMException('Request timed out after 1800000ms', 'TimeoutError'), /^The server took too long to answer\. Try again/],
  ])('says what to do about %s', async (_name, error, message) => {
    vi.mocked(deployApp).mockRejectedValueOnce(error);
    await deploy();

    expect(vi.mocked(toast.update).mock.calls).toEqual([
      ['deploy-toast', { render: expect.stringMatching(message), type: 'error', isLoading: false, autoClose: 12000 }],
    ]);
  });
});

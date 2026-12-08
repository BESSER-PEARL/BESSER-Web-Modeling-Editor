/**
 * Run ownership (BESSER `services/spec_driven/run_access.py`): the tab asks
 * `POST /run-principal` once, keeps the principal for its session and sends it
 * as `X-BESSER-Principal` on every spec-driven call. With the backend's
 * `BESSER_RUN_ACCESS_MODE=enforce`, a call without it is refused like an unknown run.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BACKEND_URL } from '../../constants/constant';
import { getRunPrincipal, RUN_PRINCIPAL_HEADER, runPrincipalHeaders } from '../runPrincipal';
import { forgetGitHubSignIn, writeGitHubSession } from '../../services/storage/githubStorage';
import { forgetRunPrincipal } from '../../services/storage/runPrincipalStorage';
import {
  cancelSpecDrivenRun,
  downloadSpecDrivenOutput,
  fetchSpecDrivenRunModel,
  finishSpecDrivenRun,
  getSpecDrivenRunEventsPage,
  previewSpecDrivenRun,
} from '../specDriven';
import { importGeneratedCode, importRepoAsRun, pushRunToGitHub } from '../github';

const PRINCIPAL = 'p'.repeat(43);
const MINT_URL = `${BACKEND_URL}/run-principal`;
const fetchMock = vi.fn();

const callsTo = (url: string) =>
  fetchMock.mock.calls.filter(([called]) => String(called) === url) as [string, RequestInit | undefined][];
const headerOf = (init: RequestInit | undefined) => new Headers(init?.headers).get(RUN_PRINCIPAL_HEADER);

beforeEach(() => {
  sessionStorage.clear();
  localStorage.clear();
  fetchMock.mockReset();
  fetchMock.mockImplementation(async (url: string) =>
    String(url) === MINT_URL
      ? new Response(JSON.stringify({ principal: PRINCIPAL, kind: 'anonymous' }))
      : new Response('{"run_id":"r1"}'),
  );
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  forgetRunPrincipal();
  sessionStorage.clear();
  localStorage.clear();
});

describe('the run principal', () => {
  it('is minted once per tab session and kept', async () => {
    const [first, second] = await Promise.all([getRunPrincipal(), getRunPrincipal()]);
    expect(first).toBe(PRINCIPAL);
    expect(second).toBe(PRINCIPAL);
    await expect(getRunPrincipal()).resolves.toBe(PRINCIPAL);
    expect(callsTo(MINT_URL)).toHaveLength(1);
    expect(callsTo(MINT_URL)[0][1]?.method).toBe('POST');
    expect(sessionStorage.getItem('besser_run_principal')).toBe(PRINCIPAL);
  });

  it("is the signed-in GitHub user's when the tab is signed in", async () => {
    writeGitHubSession('sess');
    await getRunPrincipal();
    expect(new Headers(callsTo(MINT_URL)[0][1]?.headers).get('X-GitHub-Session')).toBe('sess');
  });

  it('is asked for again after a failed mint, and a call meanwhile goes without one', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    fetchMock.mockImplementationOnce(async () => new Response('{"detail":"down"}', { status: 503 }));
    await expect(getRunPrincipal()).resolves.toBeNull();
    expect(sessionStorage.getItem('besser_run_principal')).toBeNull();
    await expect(getRunPrincipal()).resolves.toBe(PRINCIPAL);
    expect(callsTo(MINT_URL)).toHaveLength(2);
  });

  it("is forgotten on GitHub sign-out: a signed-in principal owns all of that user's runs", async () => {
    writeGitHubSession('sess');
    await getRunPrincipal();
    forgetGitHubSignIn();
    expect(runPrincipalHeaders()).toBeUndefined();
    await getRunPrincipal();
    expect(callsTo(MINT_URL)).toHaveLength(2);
    expect(new Headers(callsTo(MINT_URL)[1][1]?.headers).get('X-GitHub-Session')).toBeNull();
  });

  it('is kept for the page when sessionStorage refuses it, so the run it starts stays its own', async () => {
    vi.spyOn(sessionStorage, 'setItem').mockImplementation(() => {
      throw new DOMException('blocked', 'SecurityError');
    });
    await expect(getRunPrincipal()).resolves.toBe(PRINCIPAL);
    expect(runPrincipalHeaders()).toEqual({ [RUN_PRINCIPAL_HEADER]: PRINCIPAL });
    await getRunPrincipal();
    expect(callsTo(MINT_URL)).toHaveLength(1);
  });
});

describe('the calls that create a run mint the principal', () => {
  it('import-github-run', async () => {
    await importRepoAsRun('sess', 'me', 'shop');
    const [[, init]] = callsTo(`${BACKEND_URL}/spec-driven/import-github-run`);
    expect(headerOf(init)).toBe(PRINCIPAL);
    expect(new Headers(init?.headers).get('X-GitHub-Session')).toBe('sess');
  });

  it('import-generated-code', async () => {
    await importGeneratedCode('sess', new Blob(['x']), 'schema.sql');
    const [[, init]] = callsTo(`${BACKEND_URL}/spec-driven/import-generated-code`);
    expect(headerOf(init)).toBe(PRINCIPAL);
    expect(new Headers(init?.headers).get('X-GitHub-Session')).toBe('sess');
  });
});

describe("a call on one of the tab's runs sends the principal it holds", () => {
  beforeEach(() => sessionStorage.setItem('besser_run_principal', PRINCIPAL));

  it.each<[string, string, () => Promise<unknown>]>([
    [
      'preview',
      '/spec-driven/preview',
      () =>
        previewSpecDrivenRun({ project: {}, instructions: 'x', mode: 'modify', base_run_id: 'r1' }, { timeout: 8_000 }),
    ],
    [
      'events (polling fallback)',
      '/spec-driven/runs/r1/events.json?after=0&limit=250',
      () => getSpecDrivenRunEventsPage('r1', 0, new AbortController().signal),
    ],
    ['download', '/spec-driven/download/r1', () => downloadSpecDrivenOutput('r1')],
    ['download model', '/spec-driven/download/r1/model', () => fetchSpecDrivenRunModel('r1')],
    ['finish', '/spec-driven/finish/r1', () => finishSpecDrivenRun('r1')],
    ['cancel', '/spec-driven/cancel/r1', () => cancelSpecDrivenRun('r1')],
    [
      'push-to-github',
      '/spec-driven/push-to-github',
      () => pushRunToGitHub('sess', { run_id: 'r1' } as Parameters<typeof pushRunToGitHub>[1]),
    ],
  ])('%s', async (_name, path, call) => {
    await call();
    const calls = callsTo(`${BACKEND_URL}${path}`);
    expect(calls).toHaveLength(1);
    expect(headerOf(calls[0][1])).toBe(PRINCIPAL);
    // A new principal would own no run of this tab's: these calls never mint one.
    expect(callsTo(MINT_URL)).toHaveLength(0);
  });

  it('the cancel, on page unload too, is a keepalive fetch: a beacon cannot carry the header', async () => {
    const sendBeacon = vi.fn(() => true);
    Object.defineProperty(navigator, 'sendBeacon', { value: sendBeacon, configurable: true });
    try {
      await cancelSpecDrivenRun('r1');
      const [[, init]] = callsTo(`${BACKEND_URL}/spec-driven/cancel/r1`);
      expect(init?.keepalive).toBe(true);
      expect(headerOf(init)).toBe(PRINCIPAL);
      expect(sendBeacon).not.toHaveBeenCalled();
    } finally {
      delete (navigator as { sendBeacon?: unknown }).sendBeacon;
    }
  });
});

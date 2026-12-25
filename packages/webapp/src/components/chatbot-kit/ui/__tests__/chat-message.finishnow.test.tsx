/**
 * "Finish now" on the running card: it asks the run to stop working and run its final checks on
 * what it has. Offered only when the server advertises it; disabled once the final checks have
 * begun. The finished card of such a run says it finished early at the user's request.
 */
import React from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ChatMessage } from '../chat-message';
import type { SpecDrivenMessageState } from '@/main/features/spec-driven/types';
import { finishSpecDrivenUrl } from '@/main/shared/constants/constant';

const features: Record<string, boolean | number | undefined> = {};

vi.mock('@/main/shared/services/specDrivenConfig', async (importOriginal) => {
  const mod = await importOriginal<typeof import('@/main/shared/services/specDrivenConfig')>();
  const config = () => ({ ...mod.FALLBACK_SMART_GEN_CONFIG, features: { ...features } });
  return {
    ...mod,
    peekServerSpecDrivenConfig: vi.fn(() => config()),
    getSpecDrivenConfig: vi.fn(() => Promise.resolve(config())),
  };
});

const RUN_ID = 'a'.repeat(32);

const card = (phases: string[], overrides: Partial<SpecDrivenMessageState> = {}): SpecDrivenMessageState => ({
  runId: RUN_ID,
  phases: phases.map((phase) => ({ phase, label: phase, message: '', toolCalls: [] })),
  warnings: [],
  text: '',
  status: 'running',
  elapsedSeconds: 30,
  ...overrides,
});

const renderCard = (specDriven: SpecDrivenMessageState) =>
  render(<ChatMessage id="m1" role="assistant" content="" specDriven={specDriven} isStreaming={false} />);

beforeEach(() => {
  features.finish_now_enabled = true;
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('Finish now', () => {
  it('asks the server to finish the run, then says what happens next', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ status: 'finishing' }), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    renderCard(card(['select', 'gap', 'customize']));

    fireEvent.click(screen.getByRole('button', { name: 'Finish now' }));

    expect(fetchMock).toHaveBeenCalledWith(finishSpecDrivenUrl(RUN_ID), { method: 'POST' });
    await waitFor(() => {
      expect((screen.getByRole('button', { name: 'Finishing…' }) as HTMLButtonElement).disabled).toBe(true);
    });
    expect(screen.getByText(/stops at its next step and runs its final checks/)).toBeTruthy();
    // Stop stays available beside it.
    expect(screen.getByRole('button', { name: /^stop$/i })).toBeTruthy();
  });

  it('is offered again when the server did not find the run', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({ status: 'not_found' }), { status: 200 })));
    renderCard(card(['customize']));
    fireEvent.click(screen.getByRole('button', { name: 'Finish now' }));
    await waitFor(() => {
      expect((screen.getByRole('button', { name: 'Finish now' }) as HTMLButtonElement).disabled).toBe(false);
    });
  });

  it.each([
    ['the server did not find the run', () => Promise.resolve(new Response(JSON.stringify({ status: 'not_found' }), { status: 200 }))],
    ['the server answered with an error', () => Promise.resolve(new Response('', { status: 500 }))],
    ['the network failed', () => Promise.reject(new TypeError('Failed to fetch'))],
  ])('says the request did not reach the run when %s', async (_why, answer) => {
    const fetchMock = vi.fn(answer);
    vi.stubGlobal('fetch', fetchMock);
    renderCard(card(['customize']));
    fireEvent.click(screen.getByRole('button', { name: 'Finish now' }));

    expect(await screen.findByText(/Could not reach the run; it keeps working/)).toBeTruthy();
    expect(screen.queryByText(/stops at its next step/)).toBeNull();
    // A retry clears the note while it is in flight.
    fetchMock.mockImplementation(() => Promise.resolve(new Response(JSON.stringify({ status: 'finishing' }), { status: 200 })));
    fireEvent.click(screen.getByRole('button', { name: 'Finish now' }));
    await waitFor(() => expect(screen.queryByText(/Could not reach the run/)).toBeNull());
    expect(screen.getByText(/stops at its next step/)).toBeTruthy();
  });

  it('is disabled once the final checks have begun, and says why', () => {
    renderCard(card(['customize', 'validate']));
    const button = screen.getByRole('button', { name: 'Finish now' }) as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    expect(button.title).toBe('The final checks have already begun.');
  });

  it('is hidden when the server does not offer it', () => {
    features.finish_now_enabled = undefined;
    renderCard(card(['customize']));
    expect(screen.queryByRole('button', { name: 'Finish now' })).toBeNull();
    expect(screen.getByRole('button', { name: /^stop$/i })).toBeTruthy();
  });

  it('is gone once the run has ended, whose card says it finished early', () => {
    renderCard(card(['customize', 'validate'], { status: 'done', fileName: 'app.zip', isZip: true, finishedEarly: true }));
    expect(screen.queryByRole('button', { name: 'Finish now' })).toBeNull();
    expect(screen.getByText(/You asked this run to finish early/)).toBeTruthy();
  });
});

describe('A run the server stops when nobody is connected', () => {
  const keepOpen = () => screen.queryByText(/Keep this page open/)?.textContent;

  afterEach(() => {
    delete features.cancel_abandoned_runs;
  });

  it('says so while it runs, with the server\'s own time', () => {
    Object.assign(features, { cancel_abandoned_runs: true, disconnected_grace_seconds: 300 });
    renderCard(card(['customize']));
    expect(keepOpen()).toBe('Keep this page open: the run is stopped when nobody is connected to it for 5 minutes.');
  });

  it('says nothing when the server lets the run go on, or did not say', () => {
    Object.assign(features, { cancel_abandoned_runs: false, disconnected_grace_seconds: 300 });
    renderCard(card(['customize']));
    expect(keepOpen()).toBeUndefined();
    cleanup();
    delete features.cancel_abandoned_runs;
    renderCard(card(['customize']));
    expect(keepOpen()).toBeUndefined();
  });
});

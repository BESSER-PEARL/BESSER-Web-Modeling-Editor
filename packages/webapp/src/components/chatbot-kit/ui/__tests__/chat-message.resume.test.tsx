/**
 * An interrupted run the server kept (`resumable`) offers Resume, but only
 * when the page can resume it (`onResume` given) and only while it is stopped.
 */
import React from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { ChatMessage } from '../chat-message';
import type { SpecDrivenMessageState } from '@/main/features/spec-driven/types';

const RUN_ID = 'c'.repeat(32);

const interrupted = (overrides: Partial<SpecDrivenMessageState> = {}): SpecDrivenMessageState => ({
  runId: RUN_ID,
  phases: [],
  warnings: [{ code: 'INTERNAL', message: 'The server restarted before this run finished.', severity: 'error' }],
  text: '',
  status: 'error',
  resumable: true,
  ...overrides,
});

const renderCard = (specDriven: SpecDrivenMessageState, onResume?: (runId: string) => void, onGenerateAgain?: () => void) =>
  render(
    <ChatMessage id="m1" role="assistant" content="" specDriven={specDriven} onResume={onResume} onGenerateAgain={onGenerateAgain} />,
  );

const resumeButton = () => screen.queryByRole('button', { name: 'Resume' });

afterEach(() => {
  cleanup();
});

describe('Resume on a run card', () => {
  it('is offered on an interrupted run the server kept, and resumes that run', () => {
    const onResume = vi.fn();
    renderCard(interrupted(), onResume);

    expect(screen.getByText("The server kept this run's progress: it can continue from its last saved step.")).toBeTruthy();
    fireEvent.click(resumeButton()!);
    expect(onResume).toHaveBeenCalledWith(RUN_ID);
  });

  it('is not offered when this page cannot send the run again (e.g. after a reload)', () => {
    renderCard(interrupted());
    expect(resumeButton()).toBeNull();
  });

  it('is not offered when the server kept nothing to resume', () => {
    renderCard(interrupted({ resumable: undefined }), vi.fn());
    expect(resumeButton()).toBeNull();
  });

  it('is not offered on a running or a finished run', () => {
    renderCard(interrupted({ status: 'running' }), vi.fn());
    expect(resumeButton()).toBeNull();
    cleanup();
    renderCard(interrupted({ status: 'done', fileName: 'app.zip' }), vi.fn());
    expect(resumeButton()).toBeNull();
  });
});

describe('The next step on the card of a run without a result', () => {
  const button = (name: string) => screen.queryByRole('button', { name });

  it('is to send the request again when nothing can be resumed', () => {
    const again = vi.fn();
    renderCard(interrupted({ resumable: undefined }), undefined, again);
    fireEvent.click(button('Try again')!);
    expect(again).toHaveBeenCalledTimes(1);
    expect(screen.queryByText(/Waiting for the first event/)).toBeNull();
  });

  it('is to resume, not to pay for the run again, when the server kept its progress', () => {
    renderCard(interrupted(), vi.fn(), vi.fn());
    expect(resumeButton()).toBeTruthy();
    expect(button('Try again')).toBeNull();
  });

  it('is to follow the run when only its events were lost: it may still be working', () => {
    const reconnect = vi.fn();
    renderCard(interrupted({ resumable: undefined, connectionLost: true }), reconnect, vi.fn());
    expect(button('Try again')).toBeNull();
    fireEvent.click(button('Reconnect')!);
    expect(reconnect).toHaveBeenCalledWith(RUN_ID);
  });

  it('is offered on the latest run only', () => {
    renderCard(interrupted({ resumable: undefined }));
    expect(button('Try again')).toBeNull();
  });
});

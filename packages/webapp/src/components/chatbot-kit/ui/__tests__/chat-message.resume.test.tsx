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

const renderCard = (specDriven: SpecDrivenMessageState, onResume?: (runId: string) => void) =>
  render(<ChatMessage id="m1" role="assistant" content="" specDriven={specDriven} onResume={onResume} />);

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

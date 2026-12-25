/**
 * A run the user stopped keeps its files: the finished card says plainly that it was stopped,
 * offers the download, and says whether its final checks had run.
 */
import React from 'react';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { ChatMessage } from '../chat-message';
import type { SpecDrivenMessageState } from '@/main/features/spec-driven/types';

afterEach(cleanup);

const stopped = (phases: string[]): SpecDrivenMessageState => ({
  runId: 'f'.repeat(32),
  phases: phases.map((phase) => ({ phase, label: phase, message: '', toolCalls: [] })),
  warnings: [],
  text: '',
  status: 'done',
  fileName: 'app.zip',
  isZip: true,
  incomplete: true,
  needsDownload: true,
  stoppedByUser: true,
});

const renderCard = (specDriven: SpecDrivenMessageState) =>
  render(<ChatMessage id="m1" role="assistant" content="" specDriven={specDriven} isStreaming={false} />);

describe('the card of a run the user stopped', () => {
  it('says it was stopped and that nothing was checked when it stopped before its checks', () => {
    renderCard(stopped(['select', 'gap', 'customize']));
    expect(screen.getByText('Stopped — files kept')).toBeTruthy();
    expect(screen.queryByText('Generated — incomplete')).toBeNull();
    expect(screen.getByText(/before its final checks: the files it wrote are kept, but nothing was built/)).toBeTruthy();
    expect(screen.getByRole('button', { name: /Download/ })).toBeTruthy();
  });

  it('says only the finished checks are listed when it stopped during them', () => {
    renderCard(stopped(['select', 'customize', 'validate']));
    expect(screen.getByText(/during its final checks: the files it wrote are kept, and only the checks that finished/))
      .toBeTruthy();
  });

  it('promises no files when the run handed over none', () => {
    renderCard({ ...stopped(['customize']), fileName: undefined, needsDownload: undefined });
    expect(screen.getByText('Stopped')).toBeTruthy();
    expect(screen.getByText(/there is nothing to download/)).toBeTruthy();
    expect(screen.queryByText(/files kept|are kept/)).toBeNull();
  });

  it('names the lost connection, not the user, when the server stopped the run', () => {
    renderCard({ ...stopped(['customize']), stoppedByUser: undefined, stoppedUnattended: true, incomplete: true });
    expect(screen.getByText(/files kept/)).toBeTruthy();
    expect(screen.getByText(/Nobody was connected to this run any more/)).toBeTruthy();
    expect(screen.queryByText(/You stopped/)).toBeNull();
  });

  it('is not used for a run that was not stopped', () => {
    renderCard({ ...stopped(['customize']), stoppedByUser: undefined });
    expect(screen.queryByText('Stopped — files kept')).toBeNull();
    expect(screen.getByText('Generated — incomplete')).toBeTruthy();
  });
});

/**
 * A finished Spec-Driven run's card offers its app as the project's test app:
 * "Try the app" while the project has none (the first, public link is always a
 * click), "Open the test app" for a clean run once it has one (that run updates
 * it by itself), and "Update the test app anyway" for a run with problems.
 */
import React from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { ChatMessage, type SpecDrivenTestApp } from '../chat-message';
import type { SpecDrivenMessageState } from '@/main/features/spec-driven/types';

const RUN_ID = 'a'.repeat(32);

const finishedRun = (overrides: Partial<SpecDrivenMessageState> = {}): SpecDrivenMessageState => ({
  status: 'done',
  runId: RUN_ID,
  fileName: 'hotel.zip',
  isZip: true,
  phases: [],
  warnings: [],
  text: '',
  incomplete: false,
  ...overrides,
});

const renderCard = (specDriven: SpecDrivenMessageState, testApp?: SpecDrivenTestApp) =>
  render(<ChatMessage id="m1" role="assistant" content="" specDriven={specDriven} testApp={testApp} />);

const tryButton = () => screen.queryByRole('button', { name: 'Try the app' });
const updateButton = () => screen.queryByRole('button', { name: 'Update the test app anyway' });
const openButton = () => screen.queryByRole('button', { name: 'Open the test app' });
const testApp = (hasApp: boolean, onDeploy = vi.fn(), onShow = vi.fn(), agentApp = hasApp): SpecDrivenTestApp => ({
  hasApp,
  agentApp,
  onDeploy,
  onShow,
});

afterEach(cleanup);

describe('Run card — test app', () => {
  it('offers "Try the app" when the project has no test app, and deploys this run on a click', () => {
    const onDeploy = vi.fn();
    renderCard(finishedRun(), testApp(false, onDeploy));
    fireEvent.click(tryButton()!);
    expect(onDeploy).toHaveBeenCalledWith(RUN_ID);
  });

  it('opens the test app for a clean run once the project has one: the run updates it by itself', () => {
    const onDeploy = vi.fn();
    const onShow = vi.fn();
    renderCard(finishedRun(), testApp(true, onDeploy, onShow));
    expect(tryButton()).toBeNull();
    expect(updateButton()).toBeNull();
    fireEvent.click(openButton()!);
    expect(onShow).toHaveBeenCalledTimes(1);
    expect(onDeploy).not.toHaveBeenCalled();
  });

  it("offers \"Try the app\" for a clean run while the project's test app is the generator's web app", () => {
    const onDeploy = vi.fn();
    renderCard(finishedRun(), testApp(true, onDeploy, vi.fn(), false));
    expect(openButton()).toBeNull();
    fireEvent.click(tryButton()!);
    expect(onDeploy).toHaveBeenCalledWith(RUN_ID);
  });

  it('offers "Update the test app anyway" for a run with blockers or an incomplete run', () => {
    const onDeploy = vi.fn();
    renderCard(finishedRun({ blockerCount: 2 }), testApp(true, onDeploy));
    expect(updateButton()).toHaveAttribute(
      'title',
      'This run reported problems, so the test app was not updated automatically.',
    );
    fireEvent.click(updateButton()!);
    expect(onDeploy).toHaveBeenCalledWith(RUN_ID);
    cleanup();

    renderCard(finishedRun({ incomplete: true }), testApp(true, onDeploy));
    expect(updateButton()).not.toBeNull();
  });

  it('opens the test app for a run whose only findings are not confirmed: it updates the app by itself', () => {
    renderCard(finishedRun({ blockerCount: 2, notConfirmedCount: 2, unresolvedBlockerCount: 0 }), testApp(true));
    expect(updateButton()).toBeNull();
    expect(openButton()).not.toBeNull();
  });

  it('offers nothing while test links are off, for a running run, or for a deterministic one', () => {
    renderCard(finishedRun());
    expect(tryButton()).toBeNull();
    cleanup();
    renderCard(finishedRun({ status: 'running' }), testApp(false));
    expect(tryButton()).toBeNull();
    cleanup();
    renderCard(finishedRun({ deterministic: true }), testApp(false));
    expect(tryButton()).toBeNull();
  });
});

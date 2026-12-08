/**
 * Tests for the SpecDrivenCard rendered by ChatMessage when a message
 * carries `specDriven` state.
 *
 * Covers:
 *   - Live cost meter strip ($spent / $budget · elapsed / max)
 *   - Amber emphasis when spend crosses 80% of the budget
 *   - Stop button while running: POSTs the cancel endpoint,
 *     independent of the chat's isGenerating flag
 *   - "Download again" on done cards,
 *     re-invoking the shared artifact download helper
 */

import React from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ChatMessage } from '../chat-message';
import type { SpecDrivenMessageState } from '@/main/features/spec-driven/types';
import { cancelSpecDrivenUrl } from '@/main/shared/constants/constant';

// The card's "Download again" goes through the shared helper — mock it
// so jsdom never has to deal with URL.createObjectURL / anchor clicks.
vi.mock('@/main/shared/utils/specDrivenDownload', () => ({
  fetchAndSaveSpecDrivenArtifact: vi.fn(() =>
    Promise.resolve({ ok: true, sizeBytes: 42 }),
  ),
}));

import { fetchAndSaveSpecDrivenArtifact } from '@/main/shared/utils/specDrivenDownload';

const RUN_ID = 'f'.repeat(32);

function baseSpecDriven(overrides: Partial<SpecDrivenMessageState> = {}): SpecDrivenMessageState {
  return {
    runId: RUN_ID,
    provider: 'anthropic',
    model: 'claude-sonnet-4-6',
    phases: [
      { phase: 'generate', label: 'Running deterministic generator', message: '', toolCalls: [] },
    ],
    warnings: [],
    text: '',
    status: 'running',
    ...overrides,
  };
}

function renderCard(specDriven: SpecDrivenMessageState, isStreaming = specDriven.status === 'running') {
  return render(
    <ChatMessage
      id="m1"
      role="assistant"
      content=""
      specDriven={specDriven}
      isStreaming={isStreaming}
    />,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
});

afterEach(() => {
  cleanup();
});

describe('SpecDrivenCard — runtime meter', () => {
  it('renders elapsed / max runtime while running', () => {
    renderCard(
      baseSpecDriven({
        costUsd: 0.42,
        elapsedSeconds: 190,
        maxCost: 2.0,
        maxRuntime: 600,
      }),
    );
    expect(screen.getByText(/3m 10s \/ 10m/)).toBeTruthy();
  });

  it('never renders a dollar amount (cost estimate is not user-facing)', () => {
    const { container } = renderCard(
      baseSpecDriven({
        costUsd: 1.9,
        elapsedSeconds: 60,
        maxCost: 2.0,
        maxRuntime: 600,
      }),
    );
    expect(container.textContent).not.toContain('$');
  });

  it('renders the meter from elapsed time alone (no cost data)', () => {
    renderCard(
      baseSpecDriven({
        elapsedSeconds: 45,
        maxRuntime: 600,
      }),
    );
    expect(screen.getByText(/45s \/ 10m/)).toBeTruthy();
  });
});

describe('SpecDrivenCard — live activity strip (feels alive on long runs)', () => {
  it('shows a "Working" strip while running', () => {
    renderCard(baseSpecDriven({ elapsedSeconds: 190, maxRuntime: 600 }));
    expect(screen.getByText(/Working/)).toBeTruthy();
  });

  it('shows the elapsed clock ONCE - in the footer meter, not the strip', () => {
    // The strip used to repeat "Working - 3m 10s elapsed" above a footer
    // already reading "3m 10s / 10m", so the same clock rendered twice in one
    // card. One timer only: the footer meter, which is driven by the backend
    // cost heartbeat and therefore freezes if the transport dies.
    const { container } = renderCard(
      baseSpecDriven({ elapsedSeconds: 190, maxRuntime: 600 }),
    );
    const occurrences = (container.textContent ?? '').match(/3m 10s/g) ?? [];
    expect(occurrences).toHaveLength(1);
    expect(container.textContent).toContain('3m 10s / 10m');
    expect(container.textContent).not.toContain('elapsed');
  });

  it('adds a reassurance once a phase has run a while (>=45s)', () => {
    const { container } = renderCard(baseSpecDriven({ elapsedSeconds: 190 }));
    expect(container.textContent).toContain('Big steps can take a few minutes');
  });

  it('shows the latest note and folds what the agent wrote before its last action', () => {
    const earlier = 'First I read the scaffold.';
    const latest = 'Now I add the endpoint.';
    const { container } = renderCard(baseSpecDriven({ text: earlier + latest, noteStart: earlier.length }));
    expect(container.textContent).toContain(latest);
    expect(container.textContent).not.toContain(earlier);

    const toggle = screen.getByRole('button', { name: 'Show earlier notes' });
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(toggle);
    expect(container.textContent).toContain(earlier);
    expect(container.textContent).toContain(latest);
    fireEvent.click(screen.getByRole('button', { name: 'Hide earlier notes' }));
    expect(container.textContent).not.toContain(earlier);
  });

  it('shows all the text of a card that has no note start, with no toggle', () => {
    const { container } = renderCard(baseSpecDriven({ text: 'One note only.' }));
    expect(container.textContent).toContain('One note only.');
    expect(screen.queryByRole('button', { name: 'Show earlier notes' })).toBeNull();
  });

  it('omits the reassurance early in a run', () => {
    const { container } = renderCard(baseSpecDriven({ elapsedSeconds: 10 }));
    expect(container.textContent).not.toContain('Big steps can take a few minutes');
  });

  it('does not show the working strip once the run is finished', () => {
    const { container } = renderCard(
      baseSpecDriven({ status: 'done', fileName: 'app.zip', isZip: true }),
    );
    expect(container.textContent).not.toContain('Working —');
  });
});

describe('SpecDrivenCard — current step in the activity strip', () => {
  // Validation can run for twenty minutes, one judge call for over two: the strip
  // names the step running now, and how long it has run, instead of a stale line.
  const validating = (overrides: Partial<SpecDrivenMessageState> = {}) =>
    baseSpecDriven({
      phases: [
        {
          phase: 'customize',
          label: 'Customising output',
          message: '',
          toolCalls: [{ turn: 4, tool: 'modify_file', detail: 'path=src/pages/Orders.tsx' }],
        },
        { phase: 'validate', label: 'Validating', message: '', toolCalls: [] },
      ],
      text: 'The order list now shows the totals.',
      elapsedSeconds: 500,
      step: {
        message: 'First check: checking 35 requirements against the code',
        startedAt: 420,
        toolCallsBefore: 1,
        textBefore: 'The order list now shows the totals.'.length,
      },
      ...overrides,
    });

  it('names the step instead of a generic "Working"', () => {
    const { container } = renderCard(validating());
    expect(container.textContent).toContain('First check: checking 35 requirements against the code');
    expect(container.textContent).not.toContain('Working');
  });

  it('shows how long a long step has run, from the server heartbeat', () => {
    const { container } = renderCard(validating());
    expect(container.textContent).toContain('1m 20s on this step');
  });

  it('says nothing about time for a step that just started', () => {
    const { container } = renderCard(validating({ elapsedSeconds: 430 }));
    expect(container.textContent).not.toContain('on this step');
  });

  it('drops an action from before the step, keeps one made during it', () => {
    // A fix attempt edited a page, then the re-check started: the edit is not what runs now.
    const recheck = validating({
      phases: [
        ...validating().phases.slice(0, 1),
        {
          phase: 'validate',
          label: 'Validating',
          message: '',
          toolCalls: [{ turn: 9, tool: 'modify_file', detail: 'path=src/pages/Customers.tsx' }],
        },
      ],
      step: {
        message: 'Re-check after fix attempt 1: checking 35 requirements against the code',
        startedAt: 420,
        toolCallsBefore: 2,
        textBefore: 'The order list now shows the totals.'.length,
      },
    });
    expect(renderCard(recheck).container.textContent).not.toContain('Customers.tsx');
    cleanup();
    const fixing = { ...recheck, step: { ...recheck.step!, message: 'Fix attempt 1: fixing 2 blockers', toolCallsBefore: 1 } };
    expect(renderCard(fixing).container.textContent).toContain('Customers.tsx');
  });

  it('stops the typing cursor on prose written before the step', () => {
    const { container } = renderCard(validating());
    expect(container.querySelector('[data-testid="streaming-cursor"]')).toBeNull();
    cleanup();
    const writing = validating({ text: 'The order list now shows the totals. Next' });
    expect(renderCard(writing).container.querySelector('[data-testid="streaming-cursor"]')).not.toBeNull();
  });

  it('shows a single spinner while running', () => {
    // The status pill and the active phase row used to spin too: three loaders for one run.
    const { container } = renderCard(validating());
    expect(container.querySelectorAll('.animate-spin')).toHaveLength(1);
  });
});

describe('SpecDrivenCard — token-honest completion badge', () => {
  it('labels file provenance and does not show a raw cumulative token count', () => {
    const { container } = renderCard(
      baseSpecDriven({
        status: 'done',
        fileName: 'app.zip',
        isZip: true,
        fileCount: 12,
        tokensUsed: 120000,
        detPct: 83,
        aiPct: 8,
      }),
    );
    expect(screen.getByText('83% files unchanged from scaffold')).toBeTruthy();
    // The misleading cumulative token count must not appear as a headline, and
    // the breakdown (which does mention tokens) is collapsed by default.
    expect(container.textContent).not.toContain('120,000 tokens');
    expect(container.textContent).not.toMatch(/\btokens\b/);
  });

  it('expands a deterministic/AI breakdown when the badge is clicked', () => {
    const { container } = renderCard(
      baseSpecDriven({
        status: 'done',
        fileName: 'app.zip',
        isZip: true,
        fileCount: 12,
        tokensUsed: 120000,
        detPct: 71,
        modPct: 18,
        aiPct: 11,
      }),
    );
    // Collapsed by default.
    expect(container.textContent).not.toContain('How this was built');
    fireEvent.click(screen.getByText('71% files unchanged from scaffold'));
    // Breakdown now visible, reconciling all three buckets (71+18+11=100).
    expect(screen.getByText('How this was built')).toBeTruthy();
    expect(container.textContent).toContain('71%');
    expect(container.textContent).toContain('18%');
    expect(container.textContent).toContain('11%');
    expect(container.textContent).toContain('not requirements coverage or correctness');
    expect(container.textContent).toContain('including harness-created files');
    expect(container.textContent).not.toContain('0 LLM tokens');
    // The alarming cumulative token count is NOT shown on the card anymore.
    expect(container.textContent).not.toContain('120,000');
    expect(container.textContent).not.toMatch(/\btokens\b.*cumulative/);
  });

  it('shows an honest token breakdown (active = input + output, cached secondary)', () => {
    const { container } = renderCard(
      baseSpecDriven({
        status: 'done',
        fileName: 'app.zip',
        isZip: true,
        fileCount: 55,
        detPct: 71,
        modPct: 18,
        aiPct: 11,
        tokenUsage: { input: 182000, output: 65000, cacheRead: 2900000, total: 3147000 },
      }),
    );
    fireEvent.click(screen.getByText('71% files unchanged from scaffold'));
    // Active = 182k + 65k = 247k, shown as the headline; cached as secondary.
    expect(container.textContent).toContain('247k active tokens');
    expect(container.textContent).toContain('182k fresh input');
    expect(container.textContent).toContain('65k output');
    expect(container.textContent).toContain('2.9M cached context');
    // Cache-hit ratio: 2.9M / (2.9M + 182k) ≈ 94% — the headline health metric.
    expect(container.textContent).toContain('94% served from cache');
    // The misleading cumulative total is NOT the headline.
    expect(container.textContent).not.toContain('3.15M active');
    expect(container.textContent).not.toContain('3,147,000');
  });

  it('derives the missing middle bucket so the split always sums to ~100', () => {
    // The backend done event often omits generator_llm_modified_pct, which left
    // "71% + 11% = 82%" with an unexplained 18% gap. The card now derives the
    // middle share as the remainder.
    const { container } = renderCard(
      baseSpecDriven({
        status: 'done',
        fileName: 'app.zip',
        isZip: true,
        fileCount: 12,
        detPct: 71,
        aiPct: 11,
        // modPct intentionally absent
      }),
    );
    fireEvent.click(screen.getByText('71% files unchanged from scaffold'));
    expect(container.textContent).toContain('71%');
    expect(container.textContent).toContain('18%'); // 100 - 71 - 11, derived
    expect(container.textContent).toContain('11%');
  });

  it('omits the badge entirely when the backend sent no file split', () => {
    const { container } = renderCard(
      baseSpecDriven({
        status: 'done',
        fileName: 'app.zip',
        isZip: true,
        fileCount: 12,
        tokensUsed: 120000,
        // detPct/aiPct undefined — older backend with no split
      }),
    );
    expect(container.textContent).not.toContain('deterministic');
    expect(container.textContent).not.toMatch(/\btokens\b/);
  });

  it('keeps the deterministic run\'s "0 tokens" badge (pure generator, no LLM)', () => {
    renderCard(
      baseSpecDriven({
        status: 'done',
        fileName: 'app.zip',
        isZip: true,
        deterministic: true,
      }),
    );
    expect(screen.getByText('0 tokens')).toBeTruthy();
  });
});

describe('SpecDrivenCard — Stop button', () => {
  it('POSTs the cancel endpoint through cancelSpecDrivenRun (keepalive, fire-and-forget)', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(null, { status: 202 }));
    globalThis.fetch = fetchMock;

    renderCard(baseSpecDriven({ costUsd: 0.1, maxCost: 2.0 }));

    const stopBtn = screen.getByRole('button', { name: /stop/i });
    fireEvent.click(stopBtn);

    expect(fetchMock).toHaveBeenCalledWith(cancelSpecDrivenUrl(RUN_ID), {
      method: 'POST',
      keepalive: true,
    });
    // Button disables to prevent duplicate cancels while the backend
    // winds the stream down.
    await waitFor(() => {
      expect((screen.getByRole('button', { name: /stopping/i }) as HTMLButtonElement).disabled).toBe(true);
    });
  });

  it('re-enables Stop when the cancel request cannot reach the server', async () => {
    globalThis.fetch = vi.fn().mockRejectedValue(new TypeError('Failed to fetch'));

    renderCard(baseSpecDriven());
    fireEvent.click(screen.getByRole('button', { name: /stop/i }));

    await waitFor(() => {
      const stopButton = screen.getByRole('button', { name: /^stop$/i });
      expect((stopButton as HTMLButtonElement).disabled).toBe(false);
    });
  });

  it('re-enables Stop when the cancel request is rejected', async () => {
    globalThis.fetch = vi
      .fn()
      .mockResolvedValue(new Response(null, { status: 500 }));

    renderCard(baseSpecDriven());
    fireEvent.click(screen.getByRole('button', { name: /stop/i }));

    await waitFor(() => {
      const stopButton = screen.getByRole('button', { name: /^stop$/i });
      expect((stopButton as HTMLButtonElement).disabled).toBe(false);
    });
  });

  it('is not rendered once the run is done', () => {
    renderCard(
      baseSpecDriven({ status: 'done', fileName: 'out.zip', isZip: true, costUsd: 0.3, maxCost: 2.0 }),
      false,
    );
    expect(screen.queryByRole('button', { name: /stop/i })).toBeNull();
  });
});

describe('SpecDrivenCard — Download again', () => {
  it('re-invokes the shared artifact download helper on a done card', async () => {
    renderCard(
      baseSpecDriven({
        status: 'done',
        fileName: 'besser_smart_output.zip',
        isZip: true,
        costUsd: 0.3,
        maxCost: 2.0,
      }),
      false,
    );

    const btn = screen.getByRole('button', { name: /download again/i });
    fireEvent.click(btn);

    await waitFor(() => {
      expect(fetchAndSaveSpecDrivenArtifact).toHaveBeenCalledWith(
        RUN_ID,
        'besser_smart_output.zip',
        true,
      );
    });
  });

  it('shows a retry-failed hint when the re-download fails', async () => {
    vi.mocked(fetchAndSaveSpecDrivenArtifact).mockResolvedValueOnce({ ok: false });
    renderCard(
      baseSpecDriven({
        status: 'done',
        fileName: 'besser_smart_output.zip',
        isZip: true,
      }),
      false,
    );

    fireEvent.click(screen.getByRole('button', { name: /download again/i }));

    await waitFor(() => {
      expect(screen.getByText(/retry failed/i)).toBeTruthy();
    });
  });

  it('is not rendered while the run is still streaming', () => {
    renderCard(baseSpecDriven({ costUsd: 0.1, maxCost: 2.0 }));
    expect(screen.queryByRole('button', { name: /download again/i })).toBeNull();
  });

  it('shows a primary "Download" button (not yet saved) when needsDownload is set', () => {
    renderCard(
      baseSpecDriven({
        status: 'done',
        needsDownload: true,
        fileName: 'besser_smart_output.zip',
        isZip: true,
      }),
      false,
    );
    // Before the first save the label is "Download", not "Download again".
    expect(screen.getByRole('button', { name: /^download$/i })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /download again/i })).toBeNull();
  });

  it('switches the label to "Download again" after a successful first save', async () => {
    renderCard(
      baseSpecDriven({
        status: 'done',
        needsDownload: true,
        fileName: 'besser_smart_output.zip',
        isZip: true,
      }),
      false,
    );

    fireEvent.click(screen.getByRole('button', { name: /^download$/i }));

    await waitFor(() => {
      expect(fetchAndSaveSpecDrivenArtifact).toHaveBeenCalledWith(
        RUN_ID,
        'besser_smart_output.zip',
        true,
      );
    });
    // The save succeeded (mock resolves ok) → button becomes "Download again".
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /download again/i })).toBeTruthy();
    });
  });
});

describe('SpecDrivenCard — notice severities', () => {
  it('renders an info-severity notice without alarm styling (no amber, no code prefix)', () => {
    const { container } = renderCard(
      baseSpecDriven({
        warnings: [
          {
            code: 'INCOMPLETE',
            message:
              'The previous generation has expired, so there is nothing to edit — rebuilding from scratch instead.',
            severity: 'info',
          },
        ],
      }),
    );
    expect(container.textContent).toContain('rebuilding from scratch');
    // The machine code is a tooltip, not visible copy.
    expect(container.textContent).not.toContain('INCOMPLETE');
    const row = container.querySelector('[title="INCOMPLETE"]');
    expect(row).toBeTruthy();
    expect(row!.className).not.toContain('amber');
    expect(row!.className).not.toContain('red');
  });

  it('renders warning severity in amber and error severity in red', () => {
    const { container } = renderCard(
      baseSpecDriven({
        status: 'error',
        warnings: [
          { code: 'TIMEOUT', message: 'Runtime cap reached.', severity: 'warning' },
          { code: 'UPSTREAM_LLM', message: 'Provider unavailable.', severity: 'error' },
        ],
      }),
      false,
    );
    const warningRow = container.querySelector('[title="TIMEOUT"]');
    const errorRow = container.querySelector('[title="UPSTREAM_LLM"]');
    expect(warningRow!.className).toContain('amber');
    expect(errorRow!.className).toContain('red');
  });

  it('defaults to warning styling when severity is absent (older producers)', () => {
    const { container } = renderCard(
      baseSpecDriven({
        warnings: [{ code: 'TIMEOUT', message: 'Runtime cap reached.' }],
      }),
    );
    const row = container.querySelector('[title="TIMEOUT"]');
    expect(row!.className).toContain('amber');
  });

  it('keeps notices visible on the compact done card', () => {
    const { container } = renderCard(
      baseSpecDriven({
        status: 'done',
        needsDownload: true,
        fileName: 'besser_smart_output.zip',
        isZip: true,
        warnings: [
          { code: 'INCOMPLETE', message: 'Two issues remain unresolved.', severity: 'warning' },
        ],
      }),
      false,
    );
    expect(container.textContent).toContain('Two issues remain unresolved.');
    expect(container.querySelector('[title="INCOMPLETE"]')!.className).toContain('amber');
  });
});

describe('SpecDrivenCard — the run on the local engine', () => {
  it('names the engine instead of "claude-code / claude-code"', () => {
    renderCard(baseSpecDriven({ provider: 'claude-code', model: 'claude-code' }));
    expect(screen.getByText('Claude Code (your CLI)')).toBeTruthy();
    expect(screen.queryByText(/claude-code/)).toBeNull();
  });

  it('keeps a model the user named for the engine', () => {
    renderCard(baseSpecDriven({ provider: 'claude-code', model: 'opus' }));
    expect(screen.getByText('Claude Code (your CLI) / opus')).toBeTruthy();
  });

  it('keeps "provider / model" for every other run', () => {
    renderCard(baseSpecDriven());
    expect(screen.getByText('anthropic / claude-sonnet-4-6')).toBeTruthy();
  });
});

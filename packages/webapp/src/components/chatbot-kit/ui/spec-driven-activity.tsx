/**
 * The running card's activity strip: the step in progress (and how long it
 * has run, once that is long enough to wonder about), the action in flight
 * and the finish-notification control, and the notes on what the stream left
 * out. Split out of spec-driven-card.tsx.
 */
import { Loader2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { SpecDrivenPhaseView, SpecDrivenStepView } from '@/main/features/spec-driven/types';
import { describeToolCall } from '@/components/chatbot-kit/ui/spec-driven-actions';
import { RunNotifyControl, formatDuration } from '@/components/chatbot-kit/ui/spec-driven-run-meta';

/** A step shorter than this needs no timer; past it, a user starts to wonder. */
const STEP_SECONDS_SHOWN_FROM = 20;

/**
 * The "it's still alive" signal during a long, quiet phase (the phase spinner
 * spins even when the stream is dead, so it cannot tell a healthy run from a
 * frozen one). The clock is NOT repeated here: the footer's runtime meter is
 * the single timer, and it is driven by the backend's ~2s cost heartbeat, so
 * it KEEPS TICKING while the run is genuinely alive and FREEZES if the
 * transport dies (the stall watchdog then surfaces an error).
 */
export function RunActivityStrip({
  phases,
  step,
  elapsedSeconds,
}: {
  phases: SpecDrivenPhaseView[];
  step?: SpecDrivenStepView;
  elapsedSeconds?: number;
}) {
  const { t } = useTranslation();
  // The action in flight. One made before the current step started is over:
  // the step is what runs now.
  const lastCall = phases[phases.length - 1]?.toolCalls.slice(-1)[0];
  const toolCallCount = phases.reduce((n, p) => n + p.toolCalls.length, 0);
  const lastAction =
    lastCall && (!step || toolCallCount > step.toolCallsBefore)
      ? describeToolCall(lastCall.tool, lastCall.detail, lastCall.summary)
      : null;
  // How long the current step has run, from the server's cost heartbeat (so it
  // freezes if the stream dies).
  const stepSeconds =
    step && typeof step.startedAt === 'number' && typeof elapsedSeconds === 'number'
      ? Math.max(0, elapsedSeconds - step.startedAt)
      : undefined;

  return (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 border-t border-border bg-background/40 px-3 py-2 text-xs">
      <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-muted-foreground" />
      <span className="min-w-0 font-medium text-foreground">{step ? step.message : 'Working…'}</span>
      {stepSeconds !== undefined && stepSeconds >= STEP_SECONDS_SHOWN_FROM ? (
        <span className="font-mono text-2xs tabular-nums text-muted-foreground">
          · {t('assistant.runTrace.stepElapsed', { duration: formatDuration(stepSeconds) })}
        </span>
      ) : null}
      {typeof elapsedSeconds === 'number' && elapsedSeconds >= 45 ? (
        <span className="w-full pl-[22px] text-2xs text-muted-foreground">
          Big steps can take a few minutes — the timer keeps moving while it's running.
        </span>
      ) : null}
      <RunNotifyControl />
      {lastAction ? (
        <span className="flex w-full min-w-0 gap-2 font-mono text-2xs text-muted-foreground">
          <span className="shrink-0 font-medium text-brand">{lastAction.verb}</span>
          <span className="truncate">{lastAction.target}</span>
        </span>
      ) : null}
    </div>
  );
}

/** What the live stream left out (cost event running totals); the final result is unaffected either way. */
export function RunStreamGapNotes({ droppedEvents, lostEvents }: { droppedEvents?: number; lostEvents?: number }) {
  const { t } = useTranslation();
  return (
    <>
      {droppedEvents && droppedEvents > 0 ? (
        <p className="border-t border-border px-3 py-1.5 text-2xs text-muted-foreground">
          {t('assistant.runCard.droppedEvents', {
            defaultValue: 'Some live text updates were skipped. The final result is not affected.',
          })}
        </p>
      ) : null}
      {lostEvents && lostEvents > 0 ? (
        <p className="border-t border-border px-3 py-1.5 text-xs text-warning">
          {t('assistant.runCard.lostEvents', {
            defaultValue:
              'Some progress updates could not be shown. The final result and the download are not affected; reopen the run to see its recorded outcome.',
          })}
        </p>
      ) : null}
    </>
  );
}

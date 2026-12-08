/**
 * Small pieces of the Spec-Driven run card: the status pill, the notice list
 * and the streaming cursor (the phase row is in spec-driven-phase-row.tsx). Split out of chat-message.tsx.
 */
import { AlertTriangle, CheckCircle2, Info, Loader2, XCircle } from 'lucide-react';
import { cn } from '@/lib/utils';
import type { SpecDrivenMessageState, SpecDrivenWarningView } from '@/main/features/spec-driven/types';

export function StreamingCursor() {
  return (
    <span
      data-testid="streaming-cursor"
      className="ml-0.5 inline-block h-4 w-0.5 animate-pulse bg-foreground/60 motion-reduce:animate-none"
    />
  );
}

export function SpecDrivenStatusPill({ status }: { status: SpecDrivenMessageState['status'] }) {
  if (status === 'running') {
    return (
      <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-brand/10 px-2 py-0.5 text-2xs font-medium text-brand">
        {/* A dot, not a spinner: the activity strip below is the card's one spinner. */}
        <span aria-hidden className="size-1.5 animate-pulse rounded-full bg-brand motion-reduce:animate-none" />
        Running
      </span>
    );
  }
  if (status === 'done') {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/10 px-2 py-0.5 text-2xs font-medium text-emerald-600 dark:text-emerald-400">
        <CheckCircle2 className="h-2.5 w-2.5" />
        Done
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-red-500/10 px-2 py-0.5 text-2xs font-medium text-red-600 dark:text-red-400">
      <XCircle className="h-2.5 w-2.5" />
      Error
    </span>
  );
}

/**
 * Severity-styled notices for the run card. Terminal errors render red,
 * warnings amber, and informational notes (e.g. "previous generation
 * expired — rebuilding from scratch") in a neutral info style. Previously
 * every notice shared one amber block prefixed with a raw CAPS error code,
 * which made benign mid-run notices read as failures. The machine code is
 * kept as a tooltip for debugging.
 */
export function SpecDrivenNoticeList({ warnings }: { warnings: SpecDrivenWarningView[] }) {
  if (warnings.length === 0) return null;
  return (
    <div className="flex flex-col border-t border-border">
      {warnings.map((w, i) => {
        const severity = w.severity ?? 'warning';
        const styles =
          severity === 'error'
            ? 'bg-red-50 text-red-800 dark:bg-red-950/20 dark:text-red-200'
            : severity === 'info'
              ? 'bg-background/40 text-muted-foreground'
              : 'bg-amber-50 text-amber-800 dark:bg-amber-950/20 dark:text-amber-200';
        const IconComponent = severity === 'error' ? XCircle : severity === 'info' ? Info : AlertTriangle;
        return (
          <div key={`${w.code}-${i}`} title={w.code} className={cn('flex items-start gap-2 px-3 py-2 text-xs', styles)}>
            <IconComponent className="mt-0.5 h-3 w-3 shrink-0" />
            <span className="wrap-break-word">{w.message}</span>
          </div>
        );
      })}
    </div>
  );
}

/**
 * Small pieces of the Spec-Driven run card: the status pill, a phase row,
 * the notice list and the streaming cursor. Split out of chat-message.tsx.
 */
import { useState } from "react"
import {
  AlertTriangle,
  CheckCircle2,
  ChevronRight,
  Info,
  Loader2,
  XCircle,
} from "lucide-react"
import { cn } from "@/lib/utils"
import type {
  SpecDrivenMessageState,
  SpecDrivenPhaseView,
  SpecDrivenWarningView,
} from "@/main/features/spec-driven/types"
import { MarkdownRenderer } from "@/components/chatbot-kit/ui/markdown-renderer"
import { describeToolCall } from "@/components/chatbot-kit/ui/spec-driven-actions"

export function StreamingCursor() {
  return (
    <span className="ml-0.5 inline-block h-4 w-0.5 animate-pulse bg-foreground/60 motion-reduce:animate-none" />
  )
}

export function SpecDrivenStatusPill({ status }: { status: SpecDrivenMessageState["status"] }) {
  if (status === "running") {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-brand/10 px-2 py-0.5 text-[11px] font-medium text-brand">
        <Loader2 className="h-2.5 w-2.5 animate-spin" />
        Running
      </span>
    )
  }
  if (status === "done") {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/10 px-2 py-0.5 text-[11px] font-medium text-emerald-600 dark:text-emerald-400">
        <CheckCircle2 className="h-2.5 w-2.5" />
        Done
      </span>
    )
  }
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-red-500/10 px-2 py-0.5 text-[11px] font-medium text-red-600 dark:text-red-400">
      <XCircle className="h-2.5 w-2.5" />
      Error
    </span>
  )
}

export function SpecDrivenPhaseRow({
  phase,
  isActivePhase,
}: {
  phase: SpecDrivenPhaseView
  isActivePhase: boolean
}) {
  const hasTools = phase.toolCalls.length > 0
  const hasDetails = typeof phase.details === "string" && phase.details.length > 0
  const isExpandable = hasTools || hasDetails
  const [expanded, setExpanded] = useState(false)

  // Toggle label: prefer the action count (familiar metric); otherwise
  // a generic "details" link for phases that only carry prose (e.g.
  // gap analyser surfacing its task list).
  const toggleLabel = hasTools
    ? `${phase.toolCalls.length} ${phase.toolCalls.length === 1 ? "action" : "actions"}`
    : "details"

  return (
    <li className="border-b border-border/40 last:border-b-0">
      <div className="flex items-baseline gap-2 px-3 py-1.5">
        <span className="rounded bg-muted px-1.5 py-0.5 font-mono text-[11px] uppercase tracking-wider text-muted-foreground">
          {phase.phase}
        </span>
        <span className="text-xs font-medium text-foreground">
          {phase.label}
        </span>
        {phase.message && phase.message !== phase.label ? (
          <span className="truncate text-xs text-muted-foreground">
            — {phase.message}
          </span>
        ) : null}
        {isActivePhase ? (
          <Loader2 className="ml-1 h-3 w-3 animate-spin text-muted-foreground" />
        ) : null}
        {isExpandable ? (
          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            aria-expanded={expanded}
            aria-label={expanded ? "Hide details" : "Show details"}
            className="ml-auto inline-flex shrink-0 items-center gap-1 rounded px-1.5 py-0.5 text-[11px] text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            <span>{toggleLabel}</span>
            <ChevronRight
              className={`h-3 w-3 transition-transform ${expanded ? "rotate-90" : ""}`}
            />
          </button>
        ) : null}
      </div>
      {expanded && hasDetails ? (
        <div className="border-t border-border/40 bg-background/40 px-3 py-2 pl-6 text-xs text-muted-foreground">
          <MarkdownRenderer>{phase.details!}</MarkdownRenderer>
        </div>
      ) : null}
      {expanded && hasTools ? (
        <ul className="flex flex-col px-3 pb-2 pl-6 font-mono text-[11px] leading-[1.75]">
          {phase.toolCalls.map((tc, j) => {
            const { verb, target } = describeToolCall(tc.tool, tc.detail, tc.summary)
            return (
              <li
                key={`${tc.turn}-${tc.tool}-${j}`}
                title={`${tc.tool} · turn ${tc.turn}${tc.detail ? ` · ${tc.detail}` : ""}`}
                className="flex min-w-0 gap-2.5"
              >
                <span className="w-12 shrink-0 font-medium text-foreground">{verb}</span>
                <span className="truncate text-muted-foreground">{target}</span>
              </li>
            )
          })}
        </ul>
      ) : null}
    </li>
  )
}

/**
 * Severity-styled notices for the run card. Terminal errors render red,
 * warnings amber, and informational notes (e.g. "previous generation
 * expired — rebuilding from scratch") in a neutral info style. Previously
 * every notice shared one amber block prefixed with a raw CAPS error code,
 * which made benign mid-run notices read as failures. The machine code is
 * kept as a tooltip for debugging.
 */
export function SpecDrivenNoticeList({
  warnings,
}: {
  warnings: SpecDrivenWarningView[]
}) {
  if (warnings.length === 0) return null
  return (
    <div className="flex flex-col border-t border-border/40">
      {warnings.map((w, i) => {
        const severity = w.severity ?? "warning"
        const styles =
          severity === "error"
            ? "bg-red-50 text-red-800 dark:bg-red-950/20 dark:text-red-200"
            : severity === "info"
              ? "bg-background/40 text-muted-foreground"
              : "bg-amber-50 text-amber-800 dark:bg-amber-950/20 dark:text-amber-200"
        const IconComponent =
          severity === "error"
            ? XCircle
            : severity === "info"
              ? Info
              : AlertTriangle
        return (
          <div
            key={`${w.code}-${i}`}
            title={w.code}
            className={cn("flex items-start gap-2 px-3 py-2 text-xs", styles)}
          >
            <IconComponent className="mt-0.5 h-3 w-3 shrink-0" />
            <span className="wrap-break-word">{w.message}</span>
          </div>
        )
      })}
    </div>
  )
}

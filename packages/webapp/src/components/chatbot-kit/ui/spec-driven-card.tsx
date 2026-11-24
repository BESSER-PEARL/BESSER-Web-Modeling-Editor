/**
 * The Spec-Driven Agent run card shown in a chat message, live from the
 * Redux slice while the run streams. Split out of chat-message.tsx.
 */
import React, { useState } from "react"
import {
  AlertTriangle,
  ChevronRight,
  Download,
  FolderOpen,
  Github,
  Loader2,
  ShieldAlert,
  Sparkles,
  Square,
} from "lucide-react"
import { useTranslation } from "react-i18next"
import { cn } from "@/lib/utils"
import { badgeVariants } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { useAppSelector } from "@/main/app/store/hooks"
import {
  phaseStats,
  selectLiveSpecDrivenRun,
  unresolvedBlockerCount,
} from "@/main/features/spec-driven/state/specDrivenSlice"
import type { SpecDrivenMessageState } from "@/main/features/spec-driven/types"
import { fetchSpecDrivenArtifactBlob } from "@/main/shared/utils/specDrivenDownload"
import { useRunLifetimes } from "@/components/chatbot-kit/hooks/use-download-ttl-minutes"
import { useSpecDrivenRunExpired } from "@/main/shared/utils/specDrivenExpiry"
import { MarkdownRenderer } from "@/components/chatbot-kit/ui/markdown-renderer"
import { describeToolCall } from "@/components/chatbot-kit/ui/spec-driven-actions"
import { useSpecDrivenCardActions } from "@/components/chatbot-kit/hooks/use-spec-driven-card-actions"
import {
  SpecDrivenNoticeList,
  SpecDrivenStatusPill,
  StreamingCursor,
} from "@/components/chatbot-kit/ui/spec-driven-parts"
import { SpecDrivenPhaseRow } from "@/components/chatbot-kit/ui/spec-driven-phase-row"
import {
  RunChangesSummary,
  SpecDrivenVerificationPanel,
} from "@/components/chatbot-kit/ui/spec-driven-verification"
import {
  ResultExpiredNote,
  RunNotifyControl,
  formatDuration,
  formatExpiry,
  formatTokens,
  renderRunCost,
  useExpired,
} from "@/components/chatbot-kit/ui/spec-driven-run-meta"

/** A step shorter than this needs no timer; past it, a user starts to wonder. */
const STEP_SECONDS_SHOWN_FROM = 20

// Lazy: JSZip and the highlighter load only when someone opens the files.
const GeneratedFilesDialog = React.lazy(
  () => import("@/components/chatbot-kit/ui/generated-files-dialog")
)

/**
 * Live run card: renders the run's LIVE state straight from the Redux
 * spec-driven slice, subscribed by the message's `liveKey`.
 *
 * This is the architectural fix for the "empty bubble until the run
 * finishes" bug: the chat message itself is only a stub while the run
 * streams, and every SSE event lands in `specDriven.runs[liveKey]` via
 * `liveRunEvent` — so the card re-renders on every event by construction,
 * no matter which assistant surface (widget / drawer) is mounted, owns
 * the SSE loop, or remounts mid-run. When the run finalizes, the slice
 * entry disappears and the message carries the final snapshot instead
 * (`fallback` covers the brief window in between).
 */
export function LiveSpecDrivenCard({
  liveKey,
  fallback,
  isStreaming,
  onPushToGithub,
  onGenerateAgain,
}: {
  liveKey: string
  fallback: SpecDrivenMessageState
  isStreaming: boolean
  onPushToGithub?: (runId: string) => void
  onGenerateAgain?: () => void
}) {
  const live = useAppSelector((state) => selectLiveSpecDrivenRun(state, liveKey))
  const specDriven = live ?? fallback
  return (
    <SpecDrivenCard
      specDriven={specDriven}
      isStreaming={isStreaming || specDriven.status === "running"}
      onPushToGithub={onPushToGithub}
      onGenerateAgain={onGenerateAgain}
    />
  )
}

export function SpecDrivenCard({
  specDriven,
  isStreaming,
  onStop,
  onPushToGithub,
  onGenerateAgain,
}: {
  specDriven: SpecDrivenMessageState
  isStreaming: boolean
  /**
   * Optional override for the Stop action — defaults to a self-contained
   * fire-and-forget POST to the backend cancel endpoint. The backend
   * then terminates the SSE stream with a CANCELLED event which the
   * run's existing error handling renders. Deliberately independent of
   * the chat's `isGenerating` flag (which auto-clears after 120s and on
   * any incoming WS message — long before a spec-driven run finishes).
   */
  onStop?: (runId: string) => void
  /**
   * Push the finished generation (code + model) to GitHub. Supplied by the
   * assistant surface so the handler has the current project + GitHub auth.
   * When omitted the button is hidden. Rendered next to Download and gated on
   * the same `canRedownload` condition (a finished run with a run id + file).
   */
  onPushToGithub?: (runId: string) => void
  /** Offered on a card whose result has expired. */
  onGenerateAgain?: () => void
}) {
  const { t } = useTranslation()
  // costUsd is rendered in the finished-run summary only and explicitly marked
  // as an estimate — see renderRunCost.
  const {
    runId,
    provider,
    model,
    phases,
    step,
    warnings,
    text,
    status,
    incomplete,
    incompleteReason,
    blockerCount,
    notConfirmedCount,
    unverified,
    unverifiedReason,
    checksOff,
    verification,
    costUsd,
    elapsedSeconds,
    turns,
    maxRuntime,
    fileName,
    isZip,
    finishedAt,
    needsDownload,
    generatorUsed,
    fileCount,
    runMode,
    changedFiles,
    changedFileCount,
    modelChanges,
    detPct,
    aiPct,
    modPct,
    tokenUsage,
    deterministic,
    deterministicBlob,
  } = specDriven

  const {
    stopRequested,
    handleStop,
    redownloadState,
    handleRedownload,
    hasDownloaded,
    canDetDownload,
    handleDeterministicDownload,
    preparingPush,
    handleDeterministicPush,
  } = useSpecDrivenCardActions({
    runId,
    status,
    fileName,
    isZip,
    deterministic,
    deterministicBlob,
    onStop,
    onPushToGithub,
  })
  // Completed runs collapse to a compact line, but the phase/tool-call timeline
  // stays available behind a toggle so users can still see what the agent did.
  const [showSteps, setShowSteps] = useState(false)
  // The file-provenance badge is a disclosure (a hover-only tooltip wasn't
  // discoverable): clicking it toggles an inline breakdown of the
  // deterministic / AI-refined / AI-authored split plus the raw token count.
  const [showSplit, setShowSplit] = useState(false)
  // "View files": mounted on first open, then kept so the unpacked project
  // survives closing and reopening the dialog.
  const [viewFiles, setViewFiles] = useState(false)
  const [viewerUsed, setViewerUsed] = useState(false)
  const openViewer = () => {
    setViewerUsed(true)
    setViewFiles(true)
  }


  // The "generator wrote it, then the LLM refined it" middle bucket. The
  // backend done event doesn't always carry generator_llm_modified_pct, which
  // left an unexplained gap (e.g. 71% + 11% = 82%). Derive it as the remainder
  // so the three shares always reconcile to ~100.
  const refinedPct =
    typeof modPct === "number"
      ? modPct
      : typeof detPct === "number"
        ? Math.max(0, 100 - detPct - (typeof aiPct === "number" ? aiPct : 0))
        : undefined

  const showMeter =
    (status === "running" || status === "done") &&
    typeof elapsedSeconds === "number"
  const showStop = status === "running" && typeof runId === "string"
  // The action in flight, named in the running card's activity strip. One made
  // before the current step started is over: the step is what runs now.
  const lastCall = phases[phases.length - 1]?.toolCalls.slice(-1)[0]
  const toolCallCount = phases.reduce((n, p) => n + p.toolCalls.length, 0)
  const lastAction =
    lastCall && (!step || toolCallCount > step.toolCallsBefore)
      ? describeToolCall(lastCall.tool, lastCall.detail, lastCall.summary)
      : null
  // How long the current step has run, from the server's cost heartbeat (so it
  // freezes if the stream dies). Shown once a step is long enough to wonder about.
  const stepSeconds =
    step && typeof step.startedAt === "number" && typeof elapsedSeconds === "number"
      ? Math.max(0, elapsedSeconds - step.startedAt)
      : undefined
  // Prose written before the current step is finished: no typing cursor on it.
  const proseIsLive = !step || text.length > step.textBefore
  const serverResult =
    status === "done" &&
    typeof runId === "string" &&
    typeof fileName === "string"
  // From the run's end the server serves its download for the archive
  // lifetime, and can push it to GitHub for the (shorter or equal) workspace
  // lifetime. Past those, or once a fetch says it is gone, they cannot work.
  // Unknown lifetimes (config not loaded) expire nothing by the clock: only a fetch that finds the run gone does.
  const lifetimes = useRunLifetimes()
  const finished = serverResult && typeof finishedAt === "number" ? finishedAt : undefined
  const expiresAt = finished !== undefined && lifetimes ? finished + lifetimes.archiveSeconds * 1000 : undefined
  const pushEndsAt = finished !== undefined && lifetimes ? finished + lifetimes.workspaceSeconds * 1000 : undefined
  const expiredByClock = useExpired(expiresAt)
  const pushExpired = useExpired(pushEndsAt)
  const expiredOnServer = useSpecDrivenRunExpired(serverResult ? runId : undefined)
  const resultExpired = serverResult && (expiredByClock || expiredOnServer)
  const canRedownload = serverResult && !resultExpired
  const canPush = canRedownload && !pushExpired
  const showFooter = showMeter || showStop || canRedownload
  const canViewFiles = canRedownload || canDetDownload

  // Completed run: collapse the big phased card to a SMALL inline line with a
  // compact download button (the process timeline is no longer useful once the
  // artifact is available). Warnings and the download-failed note stay visible.
  if (status === "done") {
    const isFirstSave = needsDownload === true && !hasDownloaded
    // Trust the backend's verdict; derive it only for cards that predate
    // the flag. blockerCount also counts unverified findings, so on a
    // complete run it means "could not verify", not "unresolved".
    const isIncomplete = incomplete ?? (
      (blockerCount ?? 0) > 0 ||
      // Older persisted cards only retained the INCOMPLETE warning.
      warnings.some((warning) =>
        warning.code === "INCOMPLETE" && warning.severity !== "info"
      )
    )
    // Rules the run CHECKED and found missing from the delivered code. This
    // outranks every other status: a run can finish clean, report zero
    // blockers and still ship an app that does not enforce what was asked
    // for. Never let such a run render as "Application ready".
    const unenforcedCount = verification?.counts.shippedUnenforced ?? 0
    // A whole class of checks left no evidence: never "Application ready".
    const isUnverified = unverified === true && !isIncomplete
    // An older backend's blockerCount mixes blockers with findings not confirmed.
    const splitsNotConfirmed = typeof notConfirmedCount === "number"
    const unresolved =
      unresolvedBlockerCount({
        incomplete: isIncomplete,
        blockerCount,
        notConfirmedCount,
        unresolvedBlockerCount: specDriven.unresolvedBlockerCount,
        unverified: isUnverified,
      }) ?? 0
    // Only a backend that sends the real count: an older one's stays "Application ready".
    const hasBlockers =
      !isIncomplete && !isUnverified && (specDriven.unresolvedBlockerCount ?? 0) > 0
    return (
      <div className="w-full overflow-hidden rounded-lg border border-border bg-muted/40 text-sm">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 px-3 pb-1 pt-2.5 text-xs">
          {unenforcedCount > 0 ? (
            <ShieldAlert className="h-3.5 w-3.5 shrink-0 text-red-600 dark:text-red-400" />
          ) : isIncomplete || isUnverified || hasBlockers ? (
            <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-600" />
          ) : (
            <Sparkles className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
          )}
          <span className="text-sm font-medium text-foreground">
            {unenforcedCount > 0
              ? "Delivered — rules not enforced"
              : isIncomplete
                ? "Generated — incomplete"
                : isUnverified
                  ? runMode === "modify"
                    ? "Updated — not verified"
                    : "Generated — not verified"
                  : hasBlockers
                    ? runMode === "modify"
                      ? "Updated — blockers remain"
                      : "Generated — blockers remain"
                    : deterministic
                      ? "Generated deterministically"
                      : "Application ready"}
          </span>
          {unenforcedCount > 0 ? (
            <span className="text-2xs font-semibold text-red-700 dark:text-red-400">
              · {unenforcedCount} rule{unenforcedCount === 1 ? "" : "s"} not
              enforced
            </span>
          ) : null}
          {unresolved > 0 ? (
            <span className="text-2xs text-amber-700 dark:text-amber-400">
              · {unresolved} unresolved blocker{unresolved === 1 ? "" : "s"}
            </span>
          ) : null}
          {!splitsNotConfirmed && !isIncomplete && (blockerCount ?? 0) > 0 ? (
            <span className="text-2xs text-muted-foreground">
              · {blockerCount} could not be verified
            </span>
          ) : null}
          {splitsNotConfirmed && !isUnverified && (notConfirmedCount ?? 0) > 0 ? (
            <span className="text-2xs text-muted-foreground">
              · {notConfirmedCount} could not be confirmed
            </span>
          ) : null}
          {generatorUsed ? (
            <span className="font-mono text-2xs text-muted-foreground">
              · {generatorUsed}
            </span>
          ) : null}
          {typeof fileCount === "number" && fileCount > 0 ? (
            <span className="text-2xs text-muted-foreground">
              · {fileCount} file{fileCount === 1 ? "" : "s"}
            </span>
          ) : null}
          {!deterministic && (
            (typeof detPct === "number" && detPct > 0) || tokenUsage
          ) ? (
            <button
              type="button"
              onClick={() => setShowSplit((v) => !v)}
              aria-expanded={showSplit}
              className={cn(badgeVariants({ variant: "outline", size: "sm" }), "gap-1 border-border font-mono text-2xs font-medium text-muted-foreground hover:bg-muted hover:text-foreground")}
              title="File provenance for this run, not requirements coverage or correctness. Click for details."
            >
              {typeof detPct === "number" && detPct > 0
                ? `${detPct}% files unchanged from scaffold`
                : "file & token breakdown"}
              <ChevronRight
                className={`h-3 w-3 transition-transform ${showSplit ? "rotate-90" : ""}`}
              />
            </button>
          ) : null}
          {deterministic ? (
            <span
              className={cn(badgeVariants({ variant: "soft", size: "sm" }), "gap-1 font-mono text-2xs")}
              title="Built by BESSER's deterministic generator — no LLM, no tokens, exact output."
            >
              0 tokens
            </span>
          ) : tokenUsage ? (
            // ACTIVE = fresh input + output, never the cumulative total: that
            // re-counts context re-sent every turn and runs ~87% cache on the
            // free tier, so it reads 5x the real work. Cached context is in the
            // breakdown, one click away.
            <span
              className="inline-flex items-center gap-1 rounded-full border border-border bg-background/60 px-2 py-0.5 font-mono text-2xs font-medium text-muted-foreground"
              title="Fresh input + output — the tokens this run actually paid for. Re-sent context is counted separately in the breakdown."
            >
              {formatTokens(tokenUsage.input + tokenUsage.output)} tokens
            </span>
          ) : null}
        </div>
        <div className="flex flex-wrap items-center gap-2 px-3 pb-2.5 pt-1 text-xs">
          {phases.length > 0 ? (
            <button
              type="button"
              onClick={() => setShowSteps((v) => !v)}
              aria-expanded={showSteps}
              className="inline-flex items-center gap-0.5 rounded px-1 py-0.5 text-xs text-muted-foreground hover:bg-muted hover:text-foreground"
            >
              <span>{showSteps ? "Hide steps" : "Show steps"}</span>
              <ChevronRight
                className={`h-3 w-3 transition-transform ${showSteps ? "rotate-90" : ""}`}
              />
            </button>
          ) : null}
          {canRedownload && expiresAt !== undefined && pushEndsAt !== undefined ? (
            <span className="text-2xs text-muted-foreground">
              {!onPushToGithub || pushExpired
                ? t("assistant.runCard.downloadUntil", { time: formatExpiry(expiresAt) })
                : pushEndsAt >= expiresAt
                  ? t("assistant.runCard.availableUntil", { time: formatExpiry(expiresAt) })
                  : t("assistant.runCard.downloadAndGithubUntil", {
                      download: formatExpiry(expiresAt),
                      github: formatExpiry(pushEndsAt),
                    })}
            </span>
          ) : null}
          <span className="ml-auto flex flex-wrap items-center justify-end gap-2">
            {redownloadState === "failed" && !resultExpired ? (
              <span className="text-2xs text-red-600 dark:text-red-400">
                Retry failed
              </span>
            ) : null}
            {canViewFiles ? (
              <Button type="button" size="xs" onClick={openViewer}>
                <FolderOpen />
                View files
              </Button>
            ) : null}
            {canDetDownload ? (
              <Button
                type="button"
                size="xs"
                variant={!canViewFiles && !hasDownloaded ? "default" : "outline"}
                onClick={handleDeterministicDownload}
              >
                <Download />
                {hasDownloaded ? "Download again" : "Download"}
              </Button>
            ) : null}
            {canRedownload ? (
              <Button
                type="button"
                size="xs"
                variant={!canViewFiles && isFirstSave ? "default" : "outline"}
                onClick={() => void handleRedownload()}
                disabled={redownloadState === "busy"}
              >
                {redownloadState === "busy" ? (
                  <Loader2 className="animate-spin" />
                ) : (
                  <Download />
                )}
                {isFirstSave ? "Download" : "Download again"}
              </Button>
            ) : null}
            {canPush && onPushToGithub && runId ? (
              <Button
                type="button"
                size="xs"
                variant="outline"
                onClick={() => onPushToGithub(runId)}
              >
                <Github />
                Save to GitHub
              </Button>
            ) : canDetDownload && onPushToGithub ? (
              <Button
                type="button"
                size="xs"
                variant="outline"
                onClick={() => void handleDeterministicPush()}
                disabled={preparingPush}
              >
                {preparingPush ? <Loader2 className="animate-spin" /> : <Github />}
                Save to GitHub
              </Button>
            ) : null}
          </span>
        </div>
        {runMode === "modify" ? (
          <RunChangesSummary
            modelChanges={modelChanges ?? []}
            changedFiles={changedFiles ?? []}
            changedFileCount={changedFileCount ?? changedFiles?.length ?? 0}
          />
        ) : null}
        {/* What the app actually enforces. Absent on older / interrupted
            runs — the compact summary above then stands on its own. */}
        {verification ? (
          <SpecDrivenVerificationPanel verification={verification} />
        ) : null}
        {/* Switched off by the server's configuration: a fact, not a finding of this run. */}
        {checksOff && checksOff.length > 0 ? (
          <p className="border-t border-border px-3 py-1.5 text-2xs text-muted-foreground">
            {t("assistant.chatKit.verification.checksOff", {
              defaultValue: "Not checked on this server: {{checks}}",
              checks: checksOff.join(", "),
            })}
          </p>
        ) : null}

        {isIncomplete && incompleteReason && !warnings.some((warning) => warning.code === "INCOMPLETE") ? (
          <p className="border-t border-border px-3 py-2 text-xs text-amber-700 dark:text-amber-400">
            {incompleteReason}
          </p>
        ) : null}
        {isUnverified && unverifiedReason ? (
          <p className="border-t border-border px-3 py-2 text-xs text-amber-700 dark:text-amber-400">
            {unverifiedReason}
          </p>
        ) : null}

        {/* File-count provenance for this run, not a readiness/coverage score. */}
        {showSplit && !deterministic && typeof detPct === "number" ? (
          <div className="border-t border-border bg-background/40 px-3 py-2 text-2xs text-muted-foreground">
            <div className="mb-1.5 font-medium text-foreground">
              How this was built
            </div>
            <div aria-hidden className="mb-2 flex h-2 overflow-hidden rounded-full bg-border/60">
              <span className="bg-brand" style={{ width: `${detPct}%` }} />
              {typeof refinedPct === "number" && refinedPct > 0 ? (
                <span className="bg-brand-dark" style={{ width: `${refinedPct}%` }} />
              ) : null}
              {typeof aiPct === "number" && aiPct > 0 ? (
                <span className="bg-foreground/30" style={{ width: `${aiPct}%` }} />
              ) : null}
            </div>
            <ul className="flex flex-col gap-0.5">
              <li className="flex items-baseline gap-2">
                <span aria-hidden className="h-2 w-2 shrink-0 rounded-[2px] bg-brand" />
                <span>
                  <span className="font-mono font-medium text-foreground">{detPct}%</span>{" "}
                  scaffold files not edited in this run.
                </span>
              </li>
              {typeof refinedPct === "number" && refinedPct > 0 ? (
                <li className="flex items-baseline gap-2">
                  <span aria-hidden className="h-2 w-2 shrink-0 rounded-[2px] bg-brand-dark" />
                  <span>
                    <span className="font-mono font-medium text-foreground">{refinedPct}%</span>{" "}
                    generated by BESSER, then edited in this run.
                  </span>
                </li>
              ) : null}
              {typeof aiPct === "number" && aiPct > 0 ? (
                <li className="flex items-baseline gap-2">
                  <span aria-hidden className="h-2 w-2 shrink-0 rounded-[2px] bg-foreground/30" />
                  <span>
                    <span className="font-mono font-medium text-foreground">{aiPct}%</span>{" "}
                    additional files outside the scaffold (including
                    harness-created files).
                  </span>
                </li>
              ) : null}
            </ul>
            <p className="mt-1 text-2xs">
              File counts, not requirements coverage or correctness. Earlier-run edits may be included in the scaffold.
            </p>
            {/* Honest token accounting. Lead with ACTIVE = fresh input +
                output (the real work / cost), show cached context as a
                secondary throughput number, and never lead with the cumulative
                total that re-counts re-sent context. Falls back to a short note
                when the provider reported no split. */}
            {tokenUsage ? (
              <div className="mt-1.5 border-t border-border pt-1.5">
                <div className="text-foreground">
                  <span className="font-mono font-medium">
                    {formatTokens(tokenUsage.input + tokenUsage.output)}
                  </span>{" "}
                  active tokens
                  <span className="text-muted-foreground">
                    {" "}
                    ({formatTokens(tokenUsage.input)} fresh input ·{" "}
                    {formatTokens(tokenUsage.output)} output)
                  </span>
                </div>
                {tokenUsage.cacheRead > 0 ? (
                  <div className="text-2xs text-muted-foreground/80">
                    {formatTokens(tokenUsage.cacheRead)} cached context (re-read,
                    not new work
                    {tokenUsage.input + tokenUsage.cacheRead > 0
                      ? ` — ${Math.round(
                          (tokenUsage.cacheRead /
                            (tokenUsage.cacheRead + tokenUsage.input)) *
                            100,
                        )}% served from cache`
                      : ""}
                    )
                  </div>
                ) : null}
                {renderRunCost(costUsd)}
              </div>
            ) : (
              <div className="mt-1 text-2xs italic text-muted-foreground/80">
                File provenance does not measure token savings; unchanged files may still have been read by the agent.
              </div>
            )}
          </div>
        ) : null}

        {/* Run timeline — hidden by default, revealed via "Show steps" so users
            can still inspect the phases and tool calls after the run ends. */}
        {showSteps && phases.length > 0 ? (
          <ol className="flex flex-col border-t border-border">
            {phases.map((phase, i) => (
              <SpecDrivenPhaseRow
                key={`${phase.phase}-${i}`}
                phase={phase}
                isActivePhase={false}
                stats={phaseStats(phases, i, { costUsd, turns, elapsedSeconds })}
                showCost
              />
            ))}
          </ol>
        ) : null}

        {/* The model's own narration/output. Shown while streaming (running
            card); keep it inspectable after the run too, behind "Show steps",
            so the LLM's text isn't lost the moment the run finishes. */}
        {showSteps && typeof text === "string" && text.trim() ? (
          <div className="border-t border-border bg-background/40 px-3 py-2 text-xs text-muted-foreground">
            <MarkdownRenderer>{text}</MarkdownRenderer>
          </div>
        ) : null}

        {/* Warnings (incomplete / timeout) stay visible on the compact card */}
        <SpecDrivenNoticeList warnings={warnings} />

        {resultExpired ? (
          <ResultExpiredNote ttlSeconds={lifetimes?.archiveSeconds} onGenerateAgain={onGenerateAgain} />
        ) : null}

        {viewerUsed && canViewFiles ? (
          <React.Suspense fallback={null}>
            <GeneratedFilesDialog
              open={viewFiles}
              onOpenChange={setViewFiles}
              load={
                canDetDownload
                  ? async () => deterministicBlob ?? null
                  : () => fetchSpecDrivenArtifactBlob(runId!)
              }
              fileName={fileName || "generated_code.zip"}
              meta={generatorUsed}
              runId={runId}
              onDownload={
                canDetDownload
                  ? handleDeterministicDownload
                  : () => void handleRedownload()
              }
            />
          </React.Suspense>
        ) : null}
      </div>
    )
  }

  return (
    <div className="w-full overflow-hidden rounded-lg border border-border bg-muted/40 text-sm">
      {/* Header */}
      <div className="flex flex-wrap items-center gap-2 border-b border-border bg-muted/60 px-3 py-2 text-xs">
        <Sparkles className="h-3.5 w-3.5 text-muted-foreground" />
        <span className="font-medium text-foreground">Spec-Driven Agent</span>
        {runId ? (
          <span className="font-mono text-2xs text-muted-foreground">
            {runId.slice(0, 8)}…
          </span>
        ) : null}
        {provider ? (
          <span className="text-muted-foreground">
            • {provider}
            {model ? ` / ${model}` : ""}
          </span>
        ) : null}
        <span className="ml-auto">
          <SpecDrivenStatusPill status={status} />
        </span>
      </div>

      {/* Phases timeline */}
      {phases.length > 0 ? (
        <ol className="flex flex-col">
          {phases.map((phase, i) => {
            const isLast = i === phases.length - 1
            const isActivePhase = isLast && status === "running"
            return (
              <SpecDrivenPhaseRow
                key={`${phase.phase}-${i}`}
                phase={phase}
                isActivePhase={isActivePhase}
                stats={phaseStats(phases, i, { costUsd, turns, elapsedSeconds })}
                showCost={status !== "running"}
              />
            )
          })}
        </ol>
      ) : (
        <div className="px-3 py-2 text-xs text-muted-foreground">
          Waiting for the first event…
        </div>
      )}

      {/* Live activity strip — the "it's still alive" signal during a long,
          quiet phase (the phase spinner spins even when the stream is dead,
          so it cannot tell a healthy run from a frozen one). The clock is NOT
          repeated here: the footer's runtime meter is the single timer, and it
          is driven by the backend's ~2s cost heartbeat, so it KEEPS TICKING
          while the run is genuinely alive and FREEZES if the transport dies
          (the stall watchdog then surfaces an error). */}
      {status === "running" ? (
        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 border-t border-border bg-background/40 px-3 py-2 text-xs">
          <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-muted-foreground" />
          <span className="min-w-0 font-medium text-foreground">{step ? step.message : "Working…"}</span>
          {stepSeconds !== undefined && stepSeconds >= STEP_SECONDS_SHOWN_FROM ? (
            <span className="font-mono text-2xs tabular-nums text-muted-foreground">
              · {t("assistant.runTrace.stepElapsed", { duration: formatDuration(stepSeconds) })}
            </span>
          ) : null}
          {typeof elapsedSeconds === "number" && elapsedSeconds >= 45 ? (
            <span className="text-2xs text-muted-foreground">
              Big steps can take a few minutes — the timer keeps moving while
              it's running.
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
      ) : null}

      {/* Warnings / notices, styled by severity */}
      <SpecDrivenNoticeList warnings={warnings} />

      {/* LLM prose */}
      {text ? (
        <div className="border-t border-border bg-background/40 px-3 py-2">
          <MarkdownRenderer>{text}</MarkdownRenderer>
          {isStreaming && proseIsLive ? <StreamingCursor /> : null}
        </div>
      ) : null}

      {/* Footer: live cost/runtime meter + run controls */}
      {showFooter ? (
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 border-t border-border bg-muted/60 px-3 py-1.5 text-xs">
          {showMeter ? (
            <span className="font-mono tabular-nums text-muted-foreground">
              {formatDuration(elapsedSeconds ?? 0)}
              {typeof maxRuntime === "number"
                ? ` / ${formatDuration(maxRuntime)}`
                : ""}
            </span>
          ) : null}
          <span className="ml-auto flex items-center gap-2">
            {redownloadState === "failed" ? (
              <span className="text-2xs text-red-600 dark:text-red-400">
                Retry failed
              </span>
            ) : null}
            {canDetDownload ? (
              <Button
                type="button"
                size="xs"
                variant={hasDownloaded ? "outline" : "default"}
                onClick={handleDeterministicDownload}
              >
                <Download />
                {hasDownloaded ? "Download again" : "Download"}
              </Button>
            ) : null}
            {canRedownload ? (
              (() => {
                // First save vs. re-download. Before the user has saved
                // the artifact (the run no longer auto-downloads), show a
                // prominent primary "Download" button to signal the
                // pending action; afterwards fall back to a subtle
                // "Download again".
                const isFirstSave = needsDownload === true && !hasDownloaded
                return (
                  <Button
                    type="button"
                    size="xs"
                    variant={isFirstSave ? "default" : "outline"}
                    onClick={() => void handleRedownload()}
                    disabled={redownloadState === "busy"}
                  >
                    {redownloadState === "busy" ? (
                      <Loader2 className="animate-spin" />
                    ) : (
                      <Download />
                    )}
                    {isFirstSave ? "Download" : "Download again"}
                  </Button>
                )
              })()
            ) : null}
            {canPush && onPushToGithub && runId ? (
              <Button
                type="button"
                size="xs"
                variant="outline"
                onClick={() => onPushToGithub(runId)}
              >
                <Github />
                Save to GitHub
              </Button>
            ) : null}
            {showStop ? (
              <Button
                type="button"
                size="xs"
                variant="outline"
                onClick={handleStop}
                disabled={stopRequested}
                className="border-red-200 text-red-600 hover:bg-red-50 hover:text-red-700 dark:border-red-800/40 dark:text-red-400 dark:hover:bg-red-950/30 dark:hover:text-red-300"
              >
                <Square />
                {stopRequested ? "Stopping…" : "Stop"}
              </Button>
            ) : null}
          </span>
        </div>
      ) : null}
    </div>
  )
}

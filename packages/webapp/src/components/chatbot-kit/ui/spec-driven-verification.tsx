/**
 * The Spec-Driven run card's verification report and changed-files summary.
 * Split out of chat-message.tsx.
 */
import React, { useState } from "react"
import {
  ChevronRight,
  Code2,
  FileSearch,
  HelpCircle,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  XCircle,
} from "lucide-react"
import { useTranslation } from "react-i18next"
import { cn } from "@/lib/utils"
import type {
  SpecDrivenVerificationItemView,
  SpecDrivenVerificationView,
} from "@/main/features/spec-driven/types"

/* ------------------------------------------------------------------ */
/*  Verification report — what the delivered app actually enforces     */
/* ------------------------------------------------------------------ */

const VERIFICATION_KIND_LABELS: Record<
  SpecDrivenVerificationItemView["kind"],
  string
> = {
  requirement: "Requirement",
  ocl_constraint: "Model constraint",
  api_workflow: "API workflow",
  check: "Check",
}

type VerificationTone = "unenforced" | "failed" | "unchecked" | "found" | "verified"

const VERIFICATION_TONES: Record<
  VerificationTone,
  { body: string; chip: string; rule: string }
> = {
  unenforced: {
    body: "bg-red-50 text-red-900 dark:bg-red-950/30 dark:text-red-100",
    chip: "bg-red-100 text-red-800 dark:bg-red-900/50 dark:text-red-200",
    rule: "border-red-200 dark:border-red-900/50",
  },
  failed: {
    body: "bg-orange-50/70 text-orange-900 dark:bg-orange-950/20 dark:text-orange-100",
    chip: "bg-orange-100 text-orange-800 dark:bg-orange-900/40 dark:text-orange-200",
    rule: "border-orange-200 dark:border-orange-900/40",
  },
  unchecked: {
    body: "bg-amber-50/70 text-amber-900 dark:bg-amber-950/20 dark:text-amber-100",
    chip: "bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-200",
    rule: "border-amber-200 dark:border-amber-900/40",
  },
  found: {
    body: "bg-sky-50/70 text-sky-900 dark:bg-sky-950/20 dark:text-sky-100",
    chip: "bg-sky-100 text-sky-800 dark:bg-sky-900/40 dark:text-sky-200",
    rule: "border-sky-200 dark:border-sky-900/40",
  },
  verified: {
    body: "bg-emerald-50/70 text-emerald-900 dark:bg-emerald-950/20 dark:text-emerald-100",
    chip: "bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-200",
    rule: "border-emerald-200 dark:border-emerald-900/40",
  },
}

/**
 * One finding. `what` is the thing; `why` / `how` are the payload — the
 * evidence that makes the verdict checkable — so neither is clamped or
 * ellipsised. The backend already caps each string at 240 characters.
 */
function VerificationItemRow({
  item,
  tone,
}: {
  item: SpecDrivenVerificationItemView
  tone: VerificationTone
}) {
  const styles = VERIFICATION_TONES[tone]
  return (
    <li className={cn("border-t px-3 py-2 first:border-t-0", styles.rule)}>
      <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
        <span
          className={cn(
            "rounded px-1.5 py-0.5 font-mono text-2xs uppercase tracking-wider",
            styles.chip
          )}
        >
          {VERIFICATION_KIND_LABELS[item.kind]}
        </span>
        {item.id ? (
          <span className="font-mono text-2xs opacity-70">{item.id}</span>
        ) : null}
      </div>
      <p className="mt-1 whitespace-pre-wrap wrap-break-word text-xs font-medium leading-snug">
        {item.what}
      </p>
      {item.why ? (
        <p className="mt-1 whitespace-pre-wrap wrap-break-word text-2xs leading-snug opacity-90">
          <span className="font-semibold">Why: </span>
          {item.why}
        </p>
      ) : null}
      {item.how ? (
        <p className="mt-1 whitespace-pre-wrap wrap-break-word text-2xs leading-snug opacity-90">
          <span className="font-semibold">Checked by: </span>
          {item.how}
        </p>
      ) : null}
    </li>
  )
}

/** "Showing 5 of 23." — the lists are capped, `counts` carries the truth. */
function VerificationCapNote({
  shown,
  total,
  className,
}: {
  shown: number
  total: number
  className?: string
}) {
  if (total <= shown) return null
  return (
    <p className={cn("px-3 py-1.5 text-2xs opacity-80", className)}>
      Showing {shown} of {total}. The full list is in the run report inside the
      downloaded project.
    </p>
  )
}

/**
 * A ledger row for the four NON-headline states. Collapsed by default, but
 * the count is always on the row: the number is never hidden, only the
 * detail behind it.
 */
function VerificationSection({
  label,
  blurb,
  emptyNote,
  count,
  items,
  tone,
  icon: Icon,
}: {
  label: string
  blurb: string
  emptyNote: string
  count: number
  items: SpecDrivenVerificationItemView[]
  tone: VerificationTone
  icon: React.ComponentType<{ className?: string }>
}) {
  const [expanded, setExpanded] = useState(false)
  const styles = VERIFICATION_TONES[tone]
  const isEmpty = count === 0

  return (
    <div className="border-t border-border">
      <button
        type="button"
        onClick={() => {
          if (!isEmpty) setExpanded((v) => !v)
        }}
        aria-expanded={isEmpty ? undefined : expanded}
        disabled={isEmpty}
        className={cn(
          "flex w-full items-center gap-2 px-3 py-2 text-left text-xs",
          isEmpty ? "cursor-default text-muted-foreground" : "hover:bg-muted/60"
        )}
      >
        <Icon
          className={cn(
            "h-3.5 w-3.5 shrink-0",
            isEmpty ? "opacity-50" : undefined
          )}
        />
        <span className="font-medium text-foreground">{label}</span>
        <span
          className={cn(
            "rounded-full px-1.5 py-0.5 font-mono text-2xs font-semibold",
            isEmpty ? "bg-muted text-muted-foreground" : styles.chip
          )}
        >
          {count}
        </span>
        <span className="min-w-0 flex-1 truncate text-2xs text-muted-foreground">
          {isEmpty ? emptyNote : blurb}
        </span>
        {isEmpty ? null : (
          <ChevronRight
            className={cn(
              "h-3 w-3 shrink-0 transition-transform",
              expanded ? "rotate-90" : undefined
            )}
          />
        )}
      </button>
      {expanded && items.length > 0 ? (
        <div className={styles.body}>
          <ul className="flex flex-col">
            {items.map((item, i) => (
              <VerificationItemRow
                key={`${item.kind}-${item.id}-${i}`}
                item={item}
                tone={tone}
              />
            ))}
          </ul>
          <VerificationCapNote shown={items.length} total={count} />
        </div>
      ) : null}
      {expanded && items.length === 0 ? (
        <p className="border-t border-border px-3 py-2 text-2xs text-muted-foreground">
          The run counted {count} of these but sent no detail for them.
        </p>
      ) : null}
    </div>
  )
}

/** Paths shown before "Show all", so a large edit does not swamp the card. */
const CHANGED_FILES_PREVIEW = 4

/** What an update run changed: the model (against its base) and the code files. */
export function RunChangesSummary({
  modelChanges,
  changedFiles,
  changedFileCount,
}: {
  modelChanges: string[]
  changedFiles: string[]
  changedFileCount: number
}) {
  const { t } = useTranslation()
  const [showAll, setShowAll] = useState(false)
  const shown = showAll ? changedFiles : changedFiles.slice(0, CHANGED_FILES_PREVIEW)
  const hidden = changedFileCount - shown.length
  const title = t("assistant.chatKit.runChanges.title", { defaultValue: "What changed" })

  return (
    <section
      aria-label={title}
      className="space-y-1.5 border-t border-border px-3 py-2 text-2xs"
    >
      <p className="font-medium text-foreground">{title}</p>
      <div className="flex gap-2">
        <Sparkles className="mt-px h-3.5 w-3.5 shrink-0 text-muted-foreground" />
        <div className="min-w-0">
          <span className="font-medium text-foreground">
            {t("assistant.chatKit.runChanges.model", { defaultValue: "Model" })}
          </span>
          {modelChanges.length ? (
            <ul className="mt-0.5 space-y-0.5 text-muted-foreground">
              {modelChanges.map((change) => (
                <li key={change}>{change}</li>
              ))}
            </ul>
          ) : (
            <span className="text-muted-foreground">
              {" · "}
              {t("assistant.chatKit.runChanges.unchanged", { defaultValue: "unchanged" })}
            </span>
          )}
        </div>
      </div>
      <div className="flex gap-2">
        <Code2 className="mt-px h-3.5 w-3.5 shrink-0 text-muted-foreground" />
        <div className="min-w-0">
          <span className="font-medium text-foreground">
            {t("assistant.chatKit.runChanges.code", { defaultValue: "Code" })}
          </span>
          <span className="text-muted-foreground">
            {" · "}
            {changedFileCount === 0
              ? t("assistant.chatKit.runChanges.noFiles", { defaultValue: "no files changed" })
              : t("assistant.chatKit.runChanges.filesChanged", {
                  defaultValue: "{{count}} files changed",
                  count: changedFileCount,
                })}
          </span>
          {shown.length ? (
            <ul className="mt-0.5 space-y-0.5 font-mono text-muted-foreground">
              {shown.map((path) => (
                <li key={path} className="truncate" title={path}>
                  {path}
                </li>
              ))}
            </ul>
          ) : null}
          {hidden > 0 && changedFiles.length > shown.length ? (
            <button
              type="button"
              onClick={() => setShowAll(true)}
              className="mt-0.5 rounded px-1 text-muted-foreground hover:bg-muted hover:text-foreground"
            >
              {t("assistant.chatKit.runChanges.showAll", {
                defaultValue: "Show all {{count}}",
                count: changedFiles.length,
              })}
            </button>
          ) : hidden > 0 ? (
            <p className="mt-0.5 text-muted-foreground">
              {t("assistant.chatKit.runChanges.more", { defaultValue: "and {{count}} more", count: hidden })}
            </p>
          ) : null}
        </div>
      </div>
    </section>
  )
}

/**
 * The verification report: five visually distinct states, each labelled
 * with the TRUE total from `counts` rather than the capped list length.
 *
 * `shippedUnenforced` is the headline and is never collapsed: rules the user
 * asked for that the delivered app does not enforce must not hide behind a
 * disclosure or an aggregate blocker count.
 */
export function SpecDrivenVerificationPanel({
  verification,
}: {
  verification: SpecDrivenVerificationView
}) {
  const { t } = useTranslation()
  const { verified, foundInCode, notVerified, shippedUnenforced, failed, counts } =
    verification
  const unenforced = counts.shippedUnenforced
  const alarm = VERIFICATION_TONES.unenforced
  // Cards saved before this state existed counted source citations as verified.
  const splitsFoundInCode = foundInCode !== undefined
  const foundInCodeCount = counts.foundInCode ?? foundInCode?.length ?? 0
  // Older backends listed a failed test workflow under Could not verify.
  const failedCount = counts.failed ?? failed?.length ?? 0

  // Three always-open sections cost ~10 lines of card to say "0 / 1 / 1". They
  // collapse to one summary row the user can open.
  // Never when something shipped unenforced — see above.
  const collapsible = unenforced === 0
  const [open, setOpen] = React.useState(false)

  if (collapsible && !open) {
    return (
      <div className="border-t border-border">
        <button
          type="button"
          onClick={() => setOpen(true)}
          aria-expanded={false}
          className="flex w-full items-center gap-2 px-3 py-1.5 text-left hover:bg-muted/50"
        >
          <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
          <span className="text-2xs font-medium text-foreground">
            Verification
          </span>
          <span className="flex items-center gap-1.5 text-2xs text-muted-foreground">
            {failedCount > 0 ? (
              <>
                <span className="text-foreground">
                  {t("assistant.chatKit.verification.summaryFailed", {
                    defaultValue: "{{count}} ran and failed",
                    count: failedCount,
                  })}
                </span>
                <span aria-hidden>·</span>
              </>
            ) : null}
            <span className={counts.verified > 0 ? "text-foreground" : undefined}>
              {counts.verified} verified
            </span>
            {splitsFoundInCode ? (
              <>
                <span aria-hidden>·</span>
                <span className={foundInCodeCount > 0 ? "text-foreground" : undefined}>
                  {t("assistant.chatKit.verification.summaryFoundInCode", {
                    defaultValue: "{{count}} found in code",
                    count: foundInCodeCount,
                  })}
                </span>
              </>
            ) : null}
            <span aria-hidden>·</span>
            <span className={counts.notVerified > 0 ? "text-foreground" : undefined}>
              {counts.notVerified} unverified
            </span>
          </span>
          <ChevronRight className="ml-auto h-3 w-3 shrink-0 text-muted-foreground" />
        </button>
      </div>
    )
  }

  return (
    <div className="border-t border-border">
      {collapsible ? (
        <button
          type="button"
          onClick={() => setOpen(false)}
          aria-expanded
          className="flex w-full items-center gap-2 px-3 py-1.5 text-left hover:bg-muted/50"
        >
          <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
          <span className="text-2xs font-medium text-foreground">
            Verification
          </span>
          <ChevronRight className="ml-auto h-3 w-3 shrink-0 rotate-90 text-muted-foreground" />
        </button>
      ) : null}
      {unenforced > 0 ? (
        <section className={cn(alarm.body, "border-b-2", alarm.rule)}>
          <div className="flex items-start gap-2 px-3 py-2">
            <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
            <div className="min-w-0">
              <p className="text-sm font-semibold leading-snug">
                Delivered, but {unenforced}{" "}
                {unenforced === 1
                  ? "rule you asked for is"
                  : "rules you asked for are"}{" "}
                not enforced
              </p>
              <p className="mt-0.5 text-2xs leading-snug opacity-90">
                The application was generated and can be downloaded. Nothing in
                the delivered code enforces the following, so any behaviour
                that depends on {unenforced === 1 ? "it" : "them"} is
                unprotected.
              </p>
            </div>
          </div>
          <ul className={cn("flex flex-col border-t", alarm.rule)}>
            {shippedUnenforced.map((item, i) => (
              <VerificationItemRow
                key={`${item.kind}-${item.id}-${i}`}
                item={item}
                tone="unenforced"
              />
            ))}
          </ul>
          <VerificationCapNote
            shown={shippedUnenforced.length}
            total={unenforced}
            className={cn("border-t", alarm.rule)}
          />
        </section>
      ) : (
        <VerificationSection
          label="Not enforced"
          count={0}
          items={[]}
          tone="unenforced"
          icon={ShieldAlert}
          blurb=""
          emptyNote="Nothing we checked was found missing from the delivered code."
        />
      )}

      {failed !== undefined ? (
        <VerificationSection
          label={t("assistant.chatKit.verification.failed.label", {
            defaultValue: "Ran and failed",
          })}
          count={failedCount}
          items={failed}
          tone="failed"
          icon={XCircle}
          blurb={t("assistant.chatKit.verification.failed.blurb", {
            defaultValue:
              "A test the agent wrote ran against the app and failed; the test or the app may be wrong.",
          })}
          emptyNote={t("assistant.chatKit.verification.failed.empty", {
            defaultValue: "No test that ran against the app failed.",
          })}
        />
      ) : null}

      <VerificationSection
        label="Could not verify"
        count={counts.notVerified}
        items={notVerified}
        tone="unchecked"
        icon={HelpCircle}
        blurb="Unknown, not absent — no evidence either way."
        emptyNote="Everything in scope reached a verdict."
      />

      {foundInCode !== undefined ? (
        <VerificationSection
          label={t("assistant.chatKit.verification.foundInCode.label", {
            defaultValue: "Found in the code, not run",
          })}
          count={foundInCodeCount}
          items={foundInCode}
          tone="found"
          icon={FileSearch}
          blurb={t("assistant.chatKit.verification.foundInCode.blurb", {
            defaultValue: "Its source is cited, but no call to the running app reached it.",
          })}
          emptyNote={t("assistant.chatKit.verification.foundInCode.empty", {
            defaultValue: "Nothing rests on a source citation alone.",
          })}
        />
      ) : null}

      <VerificationSection
        label="Verified"
        count={counts.verified}
        items={verified}
        tone="verified"
        icon={ShieldCheck}
        blurb={
          splitsFoundInCode
            ? t("assistant.chatKit.verification.verifiedBlurb", {
                defaultValue: "Exercised by a call to the running app, with the evidence.",
              })
            : "Checked against the delivered code, with the evidence."
        }
        emptyNote="Nothing was confirmed working in this run."
      />

      <p className="border-t border-border px-3 py-1.5 text-2xs text-muted-foreground">
        {splitsFoundInCode
          ? t("assistant.chatKit.verification.footer", {
              defaultValue:
                "Verified means a call to the running app exercised it. Found in the code means its source is cited, but nothing ran it. Could not verify means there is no evidence either way — it is not a pass.",
            })
          : "Verified means we ran or re-checked it against the delivered code. Could not verify means there is no evidence either way — it is not a pass."}
      </p>
    </div>
  )
}

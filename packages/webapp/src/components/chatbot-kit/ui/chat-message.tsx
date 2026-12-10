import React, { Suspense, useEffect, useMemo, useState } from "react"
import type { TFunction } from "i18next"
import { cva, type VariantProps } from "class-variance-authority"
import { motion } from "framer-motion"
import {
  AlertTriangle,
  AppWindow,
  Ban,
  Bell,
  BellRing,
  CheckCircle2,
  ChevronRight,
  Circle,
  Code2,
  Download,
  FlaskConical,
  FastForward,
  FileSearch,
  FolderOpen,
  Github,
  HelpCircle,
  Info,
  Loader2,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Square,
  Terminal,
  XCircle,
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
import {
  canOfferRunNotification,
  isRunNotificationOn,
  turnOnRunNotification,
} from "@/main/features/spec-driven/runFinishNotice"
import type { AssistantTurnUsage } from "@/main/shared/types/project"
import type {
  SpecDrivenLabView,
  SpecDrivenChecklistItem,
  SpecDrivenMessageState,
  SpecDrivenPhaseView,
  SpecDrivenRunTotals,
  SpecDrivenToolCallView,
  SpecDrivenVerificationItemView,
  SpecDrivenVerificationView,
  SpecDrivenWarningView,
} from "@/main/features/spec-driven/types"
import { cancelSpecDrivenRun, finishSpecDrivenRun } from "@/main/shared/api/specDriven"
import { getGitHubAuthState } from "@/main/shared/services/github/githubAuth"
import {
  fetchAndSaveSpecDrivenArtifact,
  fetchSpecDrivenArtifactBlob,
} from "@/main/shared/utils/specDrivenDownload"
import { emitDeliveryEvent } from "@/main/shared/services/telemetry/pilotTelemetry"
import { storeGeneratedCodeForPush } from "@/main/shared/services/github/saveGeneratedCode"
import { downloadFile } from "@/main/shared/utils/download"
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible"
import {
  Dialog,
  DialogContent,
  DialogTrigger,
} from "@/components/ui/dialog"
import { FilePreview } from "@/components/chatbot-kit/ui/file-preview"
import { useObjectUrl } from "@/components/chatbot-kit/hooks/use-object-url"
import { useRunLifetimes } from "@/components/chatbot-kit/hooks/use-download-ttl-minutes"
import { useFinishNowOffered } from "@/components/chatbot-kit/hooks/use-finish-now-offered"
import { useRunModelOffer } from "@/main/features/spec-driven/runModelOffer"
import { useSpecDrivenRunExpired } from "@/main/shared/utils/specDrivenExpiry"
import { MarkdownRenderer } from "@/components/chatbot-kit/ui/markdown-renderer"
import { describeToolCall } from "@/components/chatbot-kit/ui/spec-driven-actions"
import type { LabChangeAction, LabRunDetails } from "@/components/chatbot-kit/ui/lab-run-result"
import type { LabViewRequest } from "@/main/shared/services/labSession"
import type { LabRepoKey, LabReviewResponse } from "@/main/shared/api/lab"
import {
  fixAttemptCount,
  repairTimeline,
  type FindingsSegment,
} from "@/components/chatbot-kit/ui/run-repairs"
import { track } from "@/main/shared/services/analytics/events"

const chatBubbleVariants = cva(
  "group/message relative break-words rounded-lg p-3 text-sm motion-reduce:animate-none sm:max-w-[70%]",
  {
    variants: {
      isUser: {
        true: "bg-brand text-brand-foreground",
        false: "bg-muted text-foreground",
      },
      animation: {
        none: "",
        slide: "duration-300 animate-in fade-in-0",
        scale: "duration-200 animate-in fade-in-0 zoom-in-95",
        fade: "duration-500 animate-in fade-in-0",
      },
    },
    compoundVariants: [
      {
        isUser: true,
        animation: "slide",
        class: "slide-in-from-right",
      },
      {
        isUser: false,
        animation: "slide",
        class: "slide-in-from-left",
      },
      {
        isUser: true,
        animation: "scale",
        class: "origin-bottom-right",
      },
      {
        isUser: false,
        animation: "scale",
        class: "origin-bottom-left",
      },
    ],
  }
)

type Animation = VariantProps<typeof chatBubbleVariants>["animation"]

interface Attachment {
  name?: string
  contentType?: string
  url: string
}

interface PartialToolCall {
  state: "partial-call"
  toolName: string
}

interface ToolCall {
  state: "call"
  toolName: string
}

interface ToolResult {
  state: "result"
  toolName: string
  result: {
    __cancelled?: boolean
    [key: string]: any
  }
}

type ToolInvocation = PartialToolCall | ToolCall | ToolResult

interface ReasoningPart {
  type: "reasoning"
  reasoning: string
}

interface ToolInvocationPart {
  type: "tool-invocation"
  toolInvocation: ToolInvocation
}

interface TextPart {
  type: "text"
  text: string
}

// For compatibility with AI SDK types, not used
interface SourcePart {
  type: "source"
  source?: any
}

interface FilePart {
  type: "file"
  mimeType: string
  data: string
}

interface StepStartPart {
  type: "step-start"
}

type MessagePart =
  | TextPart
  | ReasoningPart
  | ToolInvocationPart
  | SourcePart
  | FilePart
  | StepStartPart

export interface Message {
  id: string
  role: "user" | "assistant" | (string & {})
  content: string
  createdAt?: Date
  experimental_attachments?: Attachment[]
  toolInvocations?: ToolInvocation[]
  parts?: MessagePart[]
  /** True when this message represents a progress/status update. */
  isProgress?: boolean
  /** Current step index (1-based) for progress messages. */
  progressStep?: number
  /** Total number of steps for progress messages. */
  progressTotal?: number
  /** True when this message represents an error. */
  isError?: boolean
  /** True when the assistant is still streaming this message. */
  isStreaming?: boolean
  /** The injection action type, if the message was the result of an injection. */
  injectionType?: string
  /** Structured spec-driven run state, rendered as a card. */
  specDriven?: SpecDrivenMessageState
  /** BESSER Lab: who sent a message of a change's thread; `self` when it is the signed-in user. */
  sender?: { login: string; self: boolean }
  /** BESSER Lab: something that happened to the change, shown to every viewer as a centred line. */
  isNotice?: boolean
  /** BESSER Lab: what a run card shows beyond the run (report, cost, pull requests, note proposals). */
  labRun?: LabRunDetails
  /** BESSER Lab: the change's pull requests as GitHub reports them, when something in them is new. */
  labReview?: { changeId: string; review: LabReviewResponse }
  /** LLM usage of the exchange this message opens (or, restored from a project, closes), per agent turn. */
  turnUsage?: Record<string, AssistantTurnUsage>
}

/** What a BESSER Lab review card asks for its change. */
export type LabReviewAction =
  | { kind: "fixCi"; repo: LabRepoKey }
  | { kind: "addressComments"; repo: LabRepoKey; commentIds: string[] }
  | { kind: "resolveConflicts"; repo: LabRepoKey }
  | { kind: "updateFromBase"; repo: LabRepoKey }
  | { kind: "close" }

/** Carries out a review card's action on change `changeId`; a rejection is shown on the card. */
export type LabReviewActionHandler = (changeId: string, action: LabReviewAction) => Promise<void>

// Lazy: only the lab build shows review cards and run cards, and their lab modules stay out of the public main chunk.
const LabReviewCard = React.lazy(() =>
  import("@/components/chatbot-kit/ui/lab-review-card").then((module) => ({ default: module.LabReviewCard })),
)
const loadLabRunResult = () => import("@/components/chatbot-kit/ui/lab-run-result")
const LabRunResult = React.lazy(() => loadLabRunResult().then((module) => ({ default: module.LabRunResult })))
/** A lab run card's title (`labRunTitle`), loaded with the card. */
const LabRunTitle = React.lazy(() =>
  loadLabRunResult().then((module) => ({
    default: function LabRunTitle({ lab }: { lab: SpecDrivenLabView }) {
      const { t } = useTranslation()
      return <>{module.labRunTitle(t, lab)}</>
    },
  })),
)
const showLabView = (request: LabViewRequest): void => {
  void loadLabRunResult().then((module) => module.showLabView(request))
}

export interface ChatMessageProps extends Message {
  showTimeStamp?: boolean
  animation?: Animation
  actions?: React.ReactNode
  /** Always-visible status line (e.g. "Applied") rendered under the bubble. */
  status?: React.ReactNode
  /**
   * Handler for the SpecDrivenCard's "Save to GitHub" button. Supplied by the
   * assistant surface (via MessageList's messageOptions) so the push flow has
   * access to the current project + GitHub auth. When omitted, the button is
   * hidden (e.g. contexts without a project).
   */
  onPushToGithub?: (runId: string) => void
  /**
   * Starts a new run for the project once a card's result has expired.
   * When omitted, the expired card only explains what happened.
   */
  onGenerateAgain?: () => void
  /**
   * A BESSER Lab build card's "Push to the pull requests", called with the
   * card's change id once the change has pull requests. The button stays
   * disabled while the returned promise is pending; without the handler the
   * card offers no pull-request action.
   */
  onOpenPullRequest?: LabChangeAction
  /** A BESSER Lab plan card's "Build this plan", called with the card's change id; hidden when omitted. */
  onBuildPlan?: LabChangeAction
  /** A lab plan card\'s "Split into issues"; hidden when omitted. */
  onSplitPlan?: LabChangeAction
  /** A lab run card that is not the conversation's latest: shown folded, with a button to open it. */
  labCollapsed?: boolean
  /** A BESSER Lab review card's actions; without it the card only shows the status. */
  onLabReviewAction?: LabReviewActionHandler
  /**
   * Resumes an interrupted run the server kept (`specDriven.resumable`).
   * Supplied only when this page can send the run's request again.
   */
  onResume?: (runId: string) => void
  /** The project's test app, for the SpecDrivenCard's "Try the app"; omitted while test links are off. */
  testApp?: SpecDrivenTestApp
}

/** Deploy a finished run's app as the project's test app (the shell does it, see `requestTestApp`). */
export interface SpecDrivenTestApp {
  /** The project already has a test app: a clean run updates it by itself. */
  hasApp: boolean
  onDeploy: (runId: string) => void
}

/* ------------------------------------------------------------------ */
/*  MessageBadge — visual badge for different message types            */
/* ------------------------------------------------------------------ */

function MessageBadge({ message }: { message: ChatMessageProps }) {
  const { t } = useTranslation()
  if (message.isProgress) {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-blue-500/10 px-2 py-0.5 text-[10px] font-medium text-blue-600 dark:text-blue-400">
        <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-blue-500 motion-reduce:animate-none" />
        {t("assistant.chatKit.badge.inProgress")}
      </span>
    )
  }
  if (message.isError) {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-red-500/10 px-2 py-0.5 text-[10px] font-medium text-red-600 dark:text-red-400">
        {t("assistant.chatKit.badge.error")}
      </span>
    )
  }
  if (message.injectionType) {
    const labels: Record<string, string> = {
      inject_element: t("assistant.chatKit.badge.applied"),
      inject_complete_system: t("assistant.chatKit.badge.systemCreated"),
      modify_model: t("assistant.chatKit.badge.modified"),
    }
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/10 px-2 py-0.5 text-[10px] font-medium text-emerald-600 dark:text-emerald-400">
        <svg
          className="h-2.5 w-2.5"
          viewBox="0 0 12 12"
          fill="none"
        >
          <path
            d="M2 6l3 3 5-5"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
        {labels[message.injectionType] || t("assistant.chatKit.badge.applied")}
      </span>
    )
  }
  if (message.isStreaming) {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-brand/10 px-2 py-0.5 text-[10px] font-medium text-brand">
        <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-brand motion-reduce:animate-none" />
        {t("assistant.chatKit.badge.typing")}
      </span>
    )
  }
  return null
}

/* ------------------------------------------------------------------ */
/*  StreamingCursor — blinking cursor appended while streaming         */
/* ------------------------------------------------------------------ */

function StreamingCursor() {
  return (
    <span data-testid="streaming-cursor" className="ml-0.5 inline-block h-4 w-0.5 animate-pulse bg-foreground/60 motion-reduce:animate-none" />
  )
}

/** Image attachment thumbnail + lightbox; owns (and revokes) its object URL. */
function ImageAttachment({ file }: { file: File }) {
  const { t } = useTranslation()
  const objectUrl = useObjectUrl(file) ?? undefined
  return (
    <Dialog>
      <DialogTrigger asChild>
        <div className="cursor-pointer overflow-hidden rounded-lg border transition-opacity hover:opacity-80">
          <img
            alt={t("assistant.chatKit.attachmentAlt", { name: file.name })}
            className="max-h-48 max-w-[280px] object-contain"
            src={objectUrl}
          />
        </div>
      </DialogTrigger>
      <DialogContent className="flex max-h-[90vh] max-w-[90vw] items-center justify-center border-none bg-transparent p-0 shadow-none">
        <img
          alt={t("assistant.chatKit.attachmentAlt", { name: file.name })}
          className="max-h-[85vh] max-w-[85vw] rounded-lg object-contain"
          src={objectUrl}
        />
      </DialogContent>
    </Dialog>
  )
}

const ChatMessageImpl: React.FC<ChatMessageProps> = (props) => {
  const { t } = useTranslation()
  const {
    role,
    content,
    createdAt,
    showTimeStamp = false,
    animation = "scale",
    actions,
    status,
    experimental_attachments,
    toolInvocations,
    parts,
    isProgress,
    progressStep,
    progressTotal,
    isError,
    isStreaming,
    injectionType,
    specDriven,
    sender,
    isNotice,
    labRun,
    labReview,
    onPushToGithub,
    onGenerateAgain,
    onOpenPullRequest,
    onBuildPlan,
    onSplitPlan,
    labCollapsed,
    onLabReviewAction,
    onResume,
    testApp,
  } = props
  const files = useMemo(() => {
    return experimental_attachments?.map((attachment) => {
      const dataArray = dataUrlToUint8Array(attachment.url)
      const file = new File([dataArray], attachment.name ?? "Unknown", {
        type: attachment.contentType,
      })
      return file
    })
  }, [experimental_attachments])

  const isUser = role === "user"

  const formattedTime = createdAt?.toLocaleTimeString("en-US", {
    hour: "2-digit",
    minute: "2-digit",
  })

  if (isUser) {
    // A teammate's message in a lab change's thread sits on the left, under their login.
    const fromOther = Boolean(sender && !sender.self)
    return (
      <div
        className={cn("flex flex-col", fromOther ? "items-start" : "items-end")}
      >
        {sender ? (
          <span className="mb-1 flex items-center gap-1.5 px-1 text-xs text-muted-foreground">
            <img
              src={`https://github.com/${encodeURIComponent(sender.login)}.png?size=40`}
              alt=""
              width={16}
              height={16}
              loading="lazy"
              className="size-4 rounded-full bg-muted"
            />
            @{sender.login}
          </span>
        ) : null}
        {files ? (
          <div className="mb-1 flex flex-wrap gap-2">
            {files.map((file, index) => {
              if (file.type.startsWith("image/")) {
                return <ImageAttachment file={file} key={index} />
              }
              return <FilePreview file={file} key={index} />
            })}
          </div>
        ) : null}

        <div data-user="" className={cn(chatBubbleVariants({ isUser, animation }))}>
          <MarkdownRenderer>{content}</MarkdownRenderer>
        </div>

        {showTimeStamp && createdAt ? (
          <time
            dateTime={createdAt.toISOString()}
            className={cn(
              "mt-1 block px-1 text-xs opacity-50",
              animation !== "none" && "duration-500 animate-in fade-in-0"
            )}
          >
            {formattedTime}
          </time>
        ) : null}
      </div>
    )
  }

  if (parts && parts.length > 0) {
    return parts.map((part, index) => {
      if (part.type === "text") {
        const isFirstTextPart = parts.findIndex((p) => p.type === "text") === index
        const isLastTextPart =
          parts.filter((p) => p.type === "text").length - 1 ===
          parts.filter((p, i) => p.type === "text" && i <= index).length - 1

        return (
          <div
            className={cn(
              "flex flex-col",
              isUser ? "items-end" : "items-start"
            )}
            key={`text-${index}`}
          >
            {!isUser && isFirstTextPart && <MessageBadge message={props} />}
            <div className={cn(chatBubbleVariants({ isUser, animation }), !isUser && isFirstTextPart && (injectionType || isStreaming) && "mt-1")}>
              <MarkdownRenderer>{part.text}</MarkdownRenderer>
              {isStreaming && isLastTextPart && <StreamingCursor />}
              {actions ? (
                <div className="absolute -bottom-4 right-2 flex space-x-1 rounded-lg border border-border/60 bg-background p-1 text-muted-foreground shadow-sm opacity-0 transition-opacity duration-200 group-hover/message:opacity-100 group-focus-within/message:opacity-100 [@media(hover:none)]:opacity-100">
                  {actions}
                </div>
              ) : null}
            </div>
            {status && isLastTextPart ? <div className="mt-1">{status}</div> : null}

            {showTimeStamp && createdAt ? (
              <time
                dateTime={createdAt.toISOString()}
                className={cn(
                  "mt-1 block px-1 text-xs opacity-50",
                  animation !== "none" && "duration-500 animate-in fade-in-0"
                )}
              >
                {formattedTime}
              </time>
            ) : null}
          </div>
        )
      } else if (part.type === "reasoning") {
        return <ReasoningBlock key={`reasoning-${index}`} part={part} />
      } else if (part.type === "tool-invocation") {
        return (
          <ToolCall
            key={`tool-${index}`}
            toolInvocations={[part.toolInvocation]}
          />
        )
      }
      return null
    })
  }

  if (toolInvocations && toolInvocations.length > 0) {
    return <ToolCall toolInvocations={toolInvocations} />
  }

  /* ---- Progress message: compact status-bar style ---- */
  if (isProgress) {
    return (
      <div className="flex flex-col items-start">
        <div className="flex items-center gap-2 rounded-lg bg-muted/50 px-3 py-2 text-xs text-muted-foreground">
          <span className="h-3 w-3 animate-spin rounded-full border-2 border-muted-foreground/30 border-t-muted-foreground" />
          {content}
          {typeof progressTotal === "number" && progressTotal > 0 && (
            <span className="ml-auto text-[10px] opacity-60">
              {progressStep}/{progressTotal}
            </span>
          )}
        </div>
      </div>
    )
  }

  /* ---- BESSER Lab: a notice of the change, for every viewer ---- */
  if (isNotice) {
    return (
      <p role="note" className="w-full px-4 text-center text-xs text-muted-foreground">
        {content}
      </p>
    )
  }

  /* ---- BESSER Lab: the change's pull requests, with what is new in them ---- */
  if (labReview) {
    const act = onLabReviewAction && ((action: LabReviewAction) => onLabReviewAction(labReview.changeId, action))
    return (
      <div className="flex w-full flex-col items-start sm:max-w-[85%]">
        <Suspense fallback={null}>
          <LabReviewCard
            review={labReview.review}
            onFixCi={act && ((repo) => act({ kind: "fixCi", repo }))}
            onAddressComments={act && ((repo, commentIds) => act({ kind: "addressComments", repo, commentIds }))}
            onResolveConflicts={act && ((repo) => act({ kind: "resolveConflicts", repo }))}
            onUpdateBranch={act && ((repo) => act({ kind: "updateFromBase", repo }))}
            onClose={act && (() => act({ kind: "close" }))}
            onViewChanges={() => showLabView({ kind: "changes", changeId: labReview.changeId })}
          />
        </Suspense>
      </div>
    )
  }

  /* ---- Error message: red/amber alert style ---- */
  if (isError) {
    return (
      <div className="flex flex-col items-start">
        <MessageBadge message={props} />
        <div className="mt-1 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800 dark:border-red-800/30 dark:bg-red-950/20 dark:text-red-200">
          {content}
        </div>
      </div>
    )
  }

  /* ---- Spec-Driven Agent: structured run card ---- */
  if (specDriven) {
    return (
      <div className="flex w-full flex-col items-start sm:max-w-[85%]">
        {specDriven.liveKey ? (
          // Live run: the card subscribes to the Redux slice by run key,
          // so every SSE event re-renders it regardless of how the
          // conversation list itself is owned or synced. Mounted only for
          // live cards so historical/final cards (and Provider-less test
          // renders) never touch the store.
          <LiveSpecDrivenCard
            liveKey={specDriven.liveKey}
            fallback={specDriven}
            isStreaming={isStreaming === true}
            labRun={labRun}
            onPushToGithub={onPushToGithub}
            onGenerateAgain={onGenerateAgain}
            onOpenPullRequest={onOpenPullRequest}
            onBuildPlan={onBuildPlan}
            onSplitPlan={onSplitPlan}
            labCollapsed={labCollapsed}
            onResume={onResume}
            testApp={testApp}
          />
        ) : (
          <SpecDrivenCard
            specDriven={specDriven}
            isStreaming={isStreaming === true}
            labRun={labRun}
            onPushToGithub={onPushToGithub}
            onGenerateAgain={onGenerateAgain}
            onOpenPullRequest={onOpenPullRequest}
            onBuildPlan={onBuildPlan}
            onSplitPlan={onSplitPlan}
            labCollapsed={labCollapsed}
            onResume={onResume}
            testApp={testApp}
          />
        )}
        {showTimeStamp && createdAt ? (
          <time
            dateTime={createdAt.toISOString()}
            className={cn(
              "mt-1 block px-1 text-xs opacity-50",
              animation !== "none" && "duration-500 animate-in fade-in-0"
            )}
          >
            {formattedTime}
          </time>
        ) : null}
      </div>
    )
  }

  /* ---- Default assistant / fallback message ---- */
  return (
    <div className={cn("flex flex-col", isUser ? "items-end" : "items-start")}>
      {!isUser && <MessageBadge message={props} />}
      <div className={cn(chatBubbleVariants({ isUser, animation }), !isUser && (injectionType || isStreaming) && "mt-1")}>
        <MarkdownRenderer>{content}</MarkdownRenderer>
        {isStreaming && <StreamingCursor />}
        {actions ? (
          <div className="absolute -bottom-4 right-2 flex space-x-1 rounded-lg border border-border/60 bg-background p-1 text-muted-foreground shadow-sm opacity-0 transition-opacity duration-200 group-hover/message:opacity-100 group-focus-within/message:opacity-100 [@media(hover:none)]:opacity-100">
            {actions}
          </div>
        ) : null}
      </div>
      {status ? <div className="mt-1">{status}</div> : null}

      {showTimeStamp && createdAt ? (
        <time
          dateTime={createdAt.toISOString()}
          className={cn(
            "mt-1 block px-1 text-xs opacity-50",
            animation !== "none" && "duration-500 animate-in fade-in-0"
          )}
        >
          {formattedTime}
        </time>
      ) : null}
    </div>
  )
}

// Memoised: typing in the composer or streaming the newest reply must not
// re-render (and re-parse the markdown of) every older message.
export const ChatMessage = React.memo(ChatMessageImpl)
ChatMessage.displayName = "ChatMessage"

function dataUrlToUint8Array(data: string) {
  const base64 = data.split(",")[1] ?? ""
  const binary = window.atob(base64)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i)
  }
  return bytes
}

const ReasoningBlock = ({ part }: { part: ReasoningPart }) => {
  const { t } = useTranslation()
  const [isOpen, setIsOpen] = useState(false)

  return (
    <div className="mb-2 flex flex-col items-start sm:max-w-[70%]">
      <Collapsible
        open={isOpen}
        onOpenChange={setIsOpen}
        className="group w-full overflow-hidden rounded-lg border border-border/60 bg-muted/50"
      >
        <div className="flex items-center p-2">
          <CollapsibleTrigger asChild>
            <button className="flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground" aria-label={t("assistant.chatKit.toggleReasoning")}>
              <ChevronRight className="h-4 w-4 transition-transform group-data-[state=open]:rotate-90" />
              <span>{t("assistant.chatKit.thinking")}</span>
            </button>
          </CollapsibleTrigger>
        </div>
        <CollapsibleContent forceMount>
          <motion.div
            initial={false}
            animate={isOpen ? "open" : "closed"}
            variants={{
              open: { height: "auto", opacity: 1 },
              closed: { height: 0, opacity: 0 },
            }}
            transition={{ duration: 0.3, ease: [0.04, 0.62, 0.23, 0.98] }}
            className="border-t"
          >
            <div className="p-2">
              <div className="whitespace-pre-wrap text-xs">
                {part.reasoning}
              </div>
            </div>
          </motion.div>
        </CollapsibleContent>
      </Collapsible>
    </div>
  )
}

// Lazy: JSZip and the highlighter load only when someone opens the files.
const GeneratedFilesDialog = React.lazy(
  () => import("@/components/chatbot-kit/ui/generated-files-dialog")
)

function SpecDrivenStatusPill({ status, stopping = false }: { status: SpecDrivenMessageState["status"]; stopping?: boolean }) {
  const { t } = useTranslation()
  if (status === "running" && stopping) {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/10 px-2 py-0.5 text-[11px] font-medium text-amber-700 dark:text-amber-400">
        <Loader2 className="h-2.5 w-2.5 animate-spin" />
        {t("lab.runCard.stopping", { defaultValue: "Stopping" })}
      </span>
    )
  }
  if (status === "running") {
    return (
      <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-brand/10 px-2 py-0.5 text-[11px] font-medium text-brand">
        {/* A dot, not a spinner: the activity strip below is the card's one spinner. */}
        <span aria-hidden className="h-1.5 w-1.5 animate-pulse rounded-full bg-brand motion-reduce:animate-none" />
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

/** A phase's duration, LLM turns and (once the run has ended) estimated cost. */
function PhaseStats({ stats, showCost }: { stats: SpecDrivenRunTotals; showCost: boolean }) {
  const { t } = useTranslation()
  const parts = [stats.elapsedSeconds < 1 ? "<1s" : formatDuration(stats.elapsedSeconds)]
  if (stats.turns > 0) parts.push(t("assistant.runTrace.turns", { count: stats.turns }))
  // Sub-cent phases are common; two decimals would show them as "$0.00".
  const cost = showCost && stats.usd > 0
    ? `~$${stats.usd < 0.01 ? stats.usd.toFixed(4) : stats.usd.toFixed(2)}`
    : null
  return (
    <span
      data-testid="phase-stats"
      title={t("assistant.runTrace.stats")}
      className="shrink-0 font-mono text-[10.5px] tabular-nums text-muted-foreground/80"
    >
      {parts.join(" · ")}
      {cost ? <span title={t("assistant.runTrace.costEstimate")}> · {cost}</span> : null}
    </span>
  )
}

function ToolCallList({ calls }: { calls: SpecDrivenToolCallView[] }) {
  const { t } = useTranslation()
  return (
    <ul className="flex flex-col font-mono text-[11px] leading-[1.75]">
      {calls.map((tc, j) => {
        const { verb, target } = describeToolCall(tc.tool, tc.detail, tc.summary)
        return (
          <li
            key={tc.callId || `${tc.turn}-${tc.tool}-${j}`}
            title={`${tc.tool} · turn ${tc.turn}${tc.detail ? ` · ${tc.detail}` : ""}`}
            className="flex min-w-0 gap-2.5"
          >
            <span className="w-12 shrink-0 font-medium text-foreground">{verb}</span>
            <span className="truncate text-muted-foreground">{target}</span>
            {tc.status && (
              <span className="ml-auto shrink-0">
                {t(`assistant.runTrace.toolStatus.${tc.status}`)}
              </span>
            )}
          </li>
        )
      })}
    </ul>
  )
}

const FINDINGS_SHOWN = 5
/** A step shorter than this needs no timer; past it, a user starts to wonder. */
const STEP_SECONDS_SHOWN_FROM = 20

/** One validation round: what failed, and against the round before, what got fixed. */
function FindingsRound({ segment }: { segment: FindingsSegment }) {
  const { t } = useTranslation()
  const { round, diff } = segment
  const [showAll, setShowAll] = useState(false)
  const title = round.restored
    ? t("assistant.runTrace.restored")
    : round.attempt === 0
      ? t("assistant.runTrace.firstCheck")
      : t("assistant.runTrace.recheck", { attempt: round.attempt })
  const summary =
    round.blockerCount === 0
      ? t("assistant.runTrace.noBlockers")
      : [
          t("assistant.runTrace.blockers", { count: round.blockerCount }),
          round.issueCount > round.blockerCount
            ? t("assistant.runTrace.ofFindings", { count: round.issueCount })
            : null,
        ].filter(Boolean).join(" ")
  const items: { message: string; state: "fixed" | "remaining" | "added" | "open" }[] = diff
    ? [
        ...diff.fixed.map((message) => ({ message, state: "fixed" as const })),
        ...diff.remaining.map((message) => ({ message, state: "remaining" as const })),
        ...diff.added.map((message) => ({ message, state: "added" as const })),
      ]
    : round.blockers.map((message) => ({ message, state: "open" as const }))
  const shown = showAll ? items : items.slice(0, FINDINGS_SHOWN)
  const unshown = items.length - shown.length
  // The backend lists a capped number of blockers; the rest are only counted.
  const unlisted = round.blockerCount - round.blockers.length
  const stateLabel = {
    fixed: t("assistant.runTrace.fixed"),
    remaining: t("assistant.runTrace.stillFailing"),
    added: t("assistant.runTrace.new"),
    open: "",
  }
  const stateClass = {
    fixed: "text-emerald-600 dark:text-emerald-400",
    remaining: "text-red-600 dark:text-red-400",
    added: "text-amber-600 dark:text-amber-400",
    open: "",
  }
  return (
    <li data-testid="findings-round" className="py-1">
      <div className="flex items-center gap-1.5">
        {round.blockerCount === 0 ? (
          <CheckCircle2 className="h-3 w-3 shrink-0 text-emerald-600 dark:text-emerald-400" />
        ) : (
          <ShieldAlert className="h-3 w-3 shrink-0 text-red-600 dark:text-red-400" />
        )}
        <span className="font-medium text-foreground">{title}</span>
        <span className="text-muted-foreground">· {summary}</span>
      </div>
      {shown.length > 0 ? (
        <ul className="mt-0.5 flex flex-col gap-0.5 pl-[18px] font-mono text-[10.5px] leading-[1.6]">
          {shown.map((item, i) => (
            <li key={`${item.state}-${i}`} className="flex min-w-0 gap-2">
              {diff ? (
                <span className={cn("w-[84px] shrink-0 font-sans text-[10px] font-medium", stateClass[item.state])}>
                  {stateLabel[item.state]}
                </span>
              ) : (
                <span aria-hidden className="mt-[7px] h-1 w-1 shrink-0 rounded-full bg-red-500/70" />
              )}
              <span
                className={cn(
                  "min-w-0 [overflow-wrap:anywhere]",
                  item.state === "fixed" ? "text-muted-foreground/70 line-through" : "text-muted-foreground",
                )}
              >
                {item.message}
              </span>
            </li>
          ))}
        </ul>
      ) : null}
      {unshown > 0 ? (
        <button
          type="button"
          onClick={() => setShowAll(true)}
          className="ml-[18px] mt-0.5 rounded px-1 text-[10.5px] text-muted-foreground hover:bg-muted hover:text-foreground"
        >
          + {t("assistant.runTrace.more", { count: unshown })}
        </button>
      ) : unlisted > 0 && (showAll || items.length <= FINDINGS_SHOWN) ? (
        <span className="ml-[18px] text-[10.5px] text-muted-foreground">
          + {t("assistant.runTrace.more", { count: unlisted })}
        </span>
      ) : null}
    </li>
  )
}

function SpecDrivenPhaseRow({
  phase,
  isActivePhase,
  stats,
  showCost,
}: {
  phase: SpecDrivenPhaseView
  isActivePhase: boolean
  /** What this phase took; absent for rows an older backend did not stamp. */
  stats?: SpecDrivenRunTotals
  showCost: boolean
}) {
  const { t } = useTranslation()
  const hasTools = phase.toolCalls.length > 0
  const hasDetails = typeof phase.details === "string" && phase.details.length > 0
  const segments = useMemo(() => repairTimeline(phase), [phase])
  const attempts = fixAttemptCount(segments)
  // Findings are worth opening when a check failed; a clean check is the row's own message.
  const hasFindings = (phase.findings ?? []).some((r) => r.blockerCount > 0 || r.restored)
  const isExpandable = hasTools || hasDetails || hasFindings
  const [expanded, setExpanded] = useState(false)

  // Toggle label: fix attempts on a validate row that repaired; otherwise the
  // action count (familiar metric); otherwise a generic "details" link for
  // phases that only carry prose (e.g. the gap analyser's task list).
  const toggleLabel = hasFindings
    ? attempts > 0
      ? t("assistant.runTrace.fixAttempts", { count: attempts })
      : t("assistant.runTrace.findings")
    : hasTools
      ? `${phase.toolCalls.length} ${phase.toolCalls.length === 1 ? "action" : "actions"}`
      : "details"

  return (
    <li className="border-b border-border/40 last:border-b-0">
      <div className="flex min-w-0 items-baseline gap-2 px-3 py-1.5">
        {/* The active phase is marked by colour; the activity strip below carries the spinner. */}
        <span
          className={cn(
            "shrink-0 rounded px-1.5 py-0.5 font-mono text-[11px] uppercase tracking-wider",
            isActivePhase ? "bg-brand/10 text-brand" : "bg-muted text-muted-foreground",
          )}
        >
          {phase.phase}
        </span>
        <span className="min-w-0 truncate text-xs font-medium text-foreground">
          {phase.label}
        </span>
        {phase.message && phase.message !== phase.label ? (
          <span className="min-w-0 truncate text-xs text-muted-foreground">
            — {phase.message}
          </span>
        ) : null}
        {stats || isExpandable ? (
          <span className="ml-auto flex shrink-0 items-baseline gap-2">
            {stats ? <PhaseStats stats={stats} showCost={showCost} /> : null}
            {isExpandable ? (
              <button
                type="button"
                onClick={() => setExpanded((v) => !v)}
                aria-expanded={expanded}
                aria-label={expanded ? "Hide details" : "Show details"}
                className="inline-flex shrink-0 items-center gap-1 rounded px-1.5 py-0.5 text-[11px] text-muted-foreground hover:bg-muted hover:text-foreground"
              >
                <span>{toggleLabel}</span>
                <ChevronRight
                  className={`h-3 w-3 transition-transform ${expanded ? "rotate-90" : ""}`}
                />
              </button>
            ) : null}
          </span>
        ) : null}
      </div>
      {expanded && hasDetails ? (
        <div className="border-t border-border/40 bg-background/40 px-3 py-2 pl-6 text-xs text-muted-foreground">
          <MarkdownRenderer>{phase.details!}</MarkdownRenderer>
        </div>
      ) : null}
      {expanded && hasFindings ? (
        <ol data-testid="repair-timeline" className="flex flex-col px-3 pb-2 pl-6 text-[11px]">
          {segments.map((segment, i) =>
            segment.kind === "findings" ? (
              <FindingsRound key={`f-${i}`} segment={segment} />
            ) : (
              <li key={`c-${i}`} className="py-1">
                {segment.attempt !== undefined ? (
                  <div className="font-medium text-foreground">
                    {segment.calls.length > 0
                      ? t("assistant.runTrace.attempt", { attempt: segment.attempt })
                      : t("assistant.runTrace.attemptNoCalls", { attempt: segment.attempt })}
                  </div>
                ) : null}
                {segment.calls.length > 0 ? (
                  <div className="pl-[18px]">
                    <ToolCallList calls={segment.calls} />
                  </div>
                ) : null}
              </li>
            )
          )}
        </ol>
      ) : expanded && hasTools ? (
        <div className="px-3 pb-2 pl-6">
          <ToolCallList calls={phase.toolCalls} />
        </div>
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
function SpecDrivenNoticeList({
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
            <span className="break-words">{w.message}</span>
          </div>
        )
      })}
    </div>
  )
}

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
            "rounded px-1.5 py-0.5 font-mono text-[11px] uppercase tracking-wider",
            styles.chip
          )}
        >
          {VERIFICATION_KIND_LABELS[item.kind]}
        </span>
        {item.id ? (
          <span className="font-mono text-[11px] opacity-70">{item.id}</span>
        ) : null}
      </div>
      <p className="mt-1 whitespace-pre-wrap break-words text-xs font-medium leading-snug">
        {item.what}
      </p>
      {item.why ? (
        <p className="mt-1 whitespace-pre-wrap break-words text-[11px] leading-snug opacity-90">
          <span className="font-semibold">Why: </span>
          {item.why}
        </p>
      ) : null}
      {item.how ? (
        <p className="mt-1 whitespace-pre-wrap break-words text-[11px] leading-snug opacity-90">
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
    <p className={cn("px-3 py-1.5 text-[11px] opacity-80", className)}>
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
    <div className="border-t border-border/40">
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
            "rounded-full px-1.5 py-0.5 font-mono text-[11px] font-semibold",
            isEmpty ? "bg-muted text-muted-foreground" : styles.chip
          )}
        >
          {count}
        </span>
        <span className="min-w-0 flex-1 truncate text-[11px] text-muted-foreground">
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
        <p className="border-t border-border/40 px-3 py-2 text-[11px] text-muted-foreground">
          The run counted {count} of these but sent no detail for them.
        </p>
      ) : null}
    </div>
  )
}

const CHECKLIST_ICONS = {
  done: <CheckCircle2 className="mt-px h-3.5 w-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" />,
  open: <Circle className="mt-px h-3.5 w-3.5 shrink-0 text-muted-foreground" />,
  blocked: <AlertTriangle className="mt-px h-3.5 w-3.5 shrink-0 text-amber-600" />,
  dropped: <XCircle className="mt-px h-3.5 w-3.5 shrink-0 text-muted-foreground/70" />,
} as const

/** The agent's checklist: a count ("3 of 8 done") that expands to the items and their state. */
function SpecDrivenChecklist({ items }: { items: SpecDrivenChecklistItem[] }) {
  const { t } = useTranslation()
  const [open, setOpen] = useState(false)
  if (items.length === 0) return null
  // A dropped item was not asked for: it is listed, not counted.
  const counted = items.filter((item) => item.state !== "dropped")
  const done = counted.filter((item) => item.state === "done").length
  const blocked = counted.filter((item) => item.state === "blocked").length
  return (
    <div className="border-t border-border/40 px-3 py-1.5 text-xs">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="inline-flex items-center gap-1 rounded px-1 py-0.5 text-muted-foreground hover:bg-muted hover:text-foreground"
      >
        <ChevronRight className={`h-3 w-3 transition-transform ${open ? "rotate-90" : ""}`} />
        <span>{t("assistant.runCard.checklist", { done, total: counted.length })}</span>
        {blocked > 0 ? (
          <span className="text-amber-700 dark:text-amber-400">
            · {t("assistant.runCard.checklistBlocked", { count: blocked })}
          </span>
        ) : null}
      </button>
      {open ? (
        <ul className="mt-1 flex flex-col gap-1 pl-1">
          {items.map((item) => (
            <li key={item.id} className="flex min-w-0 items-start gap-1.5">
              {CHECKLIST_ICONS[item.state]}
              <span className="sr-only">{t(`assistant.runCard.checklistState.${item.state}`)}: </span>
              <span
                className={cn(
                  "min-w-0 break-words",
                  item.state === "done" || item.state === "dropped" ? "text-muted-foreground" : "text-foreground",
                  item.state === "dropped" && "line-through",
                )}
              >
                {item.text}
              </span>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  )
}

/** Paths shown before "Show all", so a large edit does not swamp the card. */
const CHANGED_FILES_PREVIEW = 4

/** What an update run changed: the model (against its base) and the code files. */
function RunChangesSummary({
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
      className="space-y-1.5 border-t border-border/60 px-3 py-2 text-[11px]"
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

/** The model the run's model sync changed, offered rather than loaded (features/spec-driven/runModelOffer). */
function RunModelOfferPanel({
  runId,
  changes,
  wholeResult,
}: {
  runId: string
  changes: string[]
  wholeResult: boolean
}) {
  const { t } = useTranslation()
  const offer = useRunModelOffer(runId, wholeResult)
  if (offer.state === "none") return null
  if (offer.state === "closed") {
    return (
      <div className="border-t border-border/60 px-3 py-1.5 text-[11px]">
        <Button type="button" size="xs" variant="ghost" onClick={offer.reopen}>
          {t("assistant.runCard.modelOffer.show", { defaultValue: "Show what the run added to the model" })}
        </Button>
      </div>
    )
  }
  const edited = offer.state === "edited"
  const title = t("assistant.runCard.modelOffer.title", { defaultValue: "The run added to the model" })

  return (
    <section aria-label={title} className="space-y-1.5 border-t border-border/60 px-3 py-2 text-[11px]">
      <p className="font-medium text-foreground">{title}</p>
      {changes.length ? (
        <ul className="space-y-0.5 text-muted-foreground">
          {changes.map((change) => (
            <li key={change}>{change}</li>
          ))}
        </ul>
      ) : null}
      <p className={edited ? "text-amber-700 dark:text-amber-400" : "text-muted-foreground"}>
        {edited
          ? t("assistant.runCard.modelOffer.editedWarning", {
              defaultValue:
                "Your diagram changed after this run started, or the editor cannot tell. Replacing it puts the run's class diagram in place of yours: changes you made to it since the run started are lost.",
            })
          : t("assistant.runCard.modelOffer.intro", { defaultValue: "Your diagram does not show these yet." })}
      </p>
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          size="xs"
          variant={edited ? "outline" : "default"}
          disabled={offer.busy}
          onClick={() => void offer.take(edited)}
        >
          {offer.busy ? <Loader2 className="animate-spin" /> : null}
          {edited
            ? t("assistant.runCard.modelOffer.replace", { defaultValue: "Replace my diagram" })
            : t("assistant.runCard.modelOffer.update", { defaultValue: "Update my diagram" })}
        </Button>
        <Button type="button" size="xs" variant="ghost" disabled={offer.busy} onClick={offer.close}>
          {t("assistant.runCard.modelOffer.notNow", { defaultValue: "Not now" })}
        </Button>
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
function SpecDrivenVerificationPanel({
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
      <div className="border-t border-border/60">
        <button
          type="button"
          onClick={() => setOpen(true)}
          aria-expanded={false}
          className="flex w-full items-center gap-2 px-3 py-1.5 text-left hover:bg-muted/50"
        >
          <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
          <span className="text-[11px] font-medium text-foreground">
            Verification
          </span>
          <span className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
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
                <span
                  className={foundInCodeCount > 0 ? "text-foreground" : undefined}
                >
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
    <div className="border-t border-border/60">
      {collapsible ? (
        <button
          type="button"
          onClick={() => setOpen(false)}
          aria-expanded
          className="flex w-full items-center gap-2 px-3 py-1.5 text-left hover:bg-muted/50"
        >
          <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
          <span className="text-[11px] font-medium text-foreground">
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
              <p className="mt-0.5 text-[11px] leading-snug opacity-90">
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

      {splitsFoundInCode ? (
        <VerificationSection
          label={t("assistant.chatKit.verification.foundInCode.label", {
            defaultValue: "Found in the code, not run",
          })}
          count={foundInCodeCount}
          items={foundInCode}
          tone="found"
          icon={FileSearch}
          blurb={t("assistant.chatKit.verification.foundInCode.blurb", {
            defaultValue:
              "Its source is cited, but no call to the running app reached it.",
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
                defaultValue:
                  "Exercised by a call to the running app, with the evidence.",
              })
            : "Checked against the delivered code, with the evidence."
        }
        emptyNote="Nothing was confirmed working in this run."
      />

      <p className="border-t border-border/40 px-3 py-1.5 text-[11px] text-muted-foreground">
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

/** `3m 10s` / `45s` / `10m` — compact duration for the runtime meter. */
function formatDuration(totalSeconds: number): string {
  const s = Math.max(0, Math.round(totalSeconds))
  const m = Math.floor(s / 60)
  const rem = s % 60
  if (m === 0) return `${rem}s`
  if (rem === 0) return `${m}m`
  return `${m}m ${rem}s`
}

/** Compact token count: 940 → "940", 3_200 → "3.2k", 2_900_000 → "2.9M". */
function formatTokens(n: number): string {
  if (!Number.isFinite(n) || n < 0) return "0"
  if (n < 1_000) return `${Math.round(n)}`
  if (n < 1_000_000) {
    const k = n / 1_000
    return `${k < 10 ? k.toFixed(1).replace(/\.0$/, "") : Math.round(k)}k`
  }
  const mm = n / 1_000_000
  return `${mm < 10 ? mm.toFixed(2).replace(/\.?0+$/, "") : Math.round(mm)}M`
}

/**
 * What the run cost, as a clearly-labelled estimate: token counts times a static
 * price table, so an approximation rather than an invoice.
 *
 * Exactly $0 is meaningful rather than missing — the keyless free tier and
 * self-hosted models are priced at zero deliberately (_is_free_local_model in
 * llm_client.py), so "no cost" is the true answer, not an absent measurement.
 */
function renderRunCost(costUsd?: number) {
  if (typeof costUsd !== "number" || !Number.isFinite(costUsd)) return null
  if (costUsd <= 0) {
    return (
      <div className="text-[11px] text-muted-foreground/80">
        No cost — this run used the free tier.
      </div>
    )
  }
  // Sub-cent runs are common; two decimals would render them all as "$0.00".
  const shown = costUsd < 0.01 ? costUsd.toFixed(4) : costUsd.toFixed(2)
  return (
    <div
      className="text-[11px] text-muted-foreground/80"
      title="Estimated from token counts at list prices. Approximate — not a bill."
    >
      ~<span className="font-mono">${shown}</span> estimated cost
    </div>
  )
}

/**
 * "Notify me when it is done" on a running card: asks the browser's permission
 * on click; hidden where notifications are unsupported or refused.
 */
function RunNotifyControl() {
  const { t } = useTranslation()
  const [on, setOn] = useState(isRunNotificationOn)
  const [offered, setOffered] = useState(canOfferRunNotification)
  if (on) {
    return (
      <span className="ml-auto inline-flex items-center gap-1 text-[11px] text-muted-foreground">
        <BellRing className="h-3 w-3" />
        {t("assistant.runCard.notifyOn")}
      </span>
    )
  }
  if (!offered) return null
  return (
    <Button
      type="button"
      size="xs"
      variant="ghost"
      className="ml-auto text-[11px] text-muted-foreground"
      onClick={() => {
        void turnOnRunNotification().then((granted) => {
          setOn(granted)
          setOffered(canOfferRunNotification())
        })
      }}
    >
      <Bell />
      {t("assistant.runCard.notifyMe")}
    </Button>
  )
}

/** The configured download lifetime in words: whole hours when it is a multiple of an hour, else minutes. */
function lifetimeText(t: TFunction, ttlSeconds: number): string {
  return ttlSeconds >= 3600 && ttlSeconds % 3600 === 0
    ? t("assistant.runCard.lifetimeHours", { count: ttlSeconds / 3600 })
    : t("assistant.runCard.lifetimeMinutes", { count: Math.max(1, Math.round(ttlSeconds / 60)) })
}

/** "14:30", or "12 Nov, 14:30" when the time is not today. */
function formatExpiry(at: number): string {
  const when = new Date(at)
  const sameDay = when.toDateString() === new Date().toDateString()
  return when.toLocaleString(undefined, {
    ...(sameDay ? {} : { day: "numeric", month: "short" }),
    hour: "2-digit",
    minute: "2-digit",
  })
}

/** True once `expiresAt` has passed; re-renders at that moment. */
function useExpired(expiresAt: number | undefined): boolean {
  const [expired, setExpired] = useState(() => expiresAt !== undefined && Date.now() >= expiresAt)
  useEffect(() => {
    if (expiresAt === undefined) {
      setExpired(false)
      return
    }
    const left = expiresAt - Date.now()
    setExpired(left <= 0)
    if (left <= 0) return
    const timer = setTimeout(() => setExpired(true), Math.min(left, 2_147_483_647))
    return () => clearTimeout(timer)
  }, [expiresAt])
  return expired
}

/** The server no longer holds the run's output: say so and offer a new run. */
function ResultExpiredNote({ ttlSeconds, onGenerateAgain }: { ttlSeconds?: number; onGenerateAgain?: () => void }) {
  const { t } = useTranslation()
  return (
    <div
      role="status"
      className="flex flex-wrap items-center gap-2 border-t border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:border-amber-800/30 dark:bg-amber-950/20 dark:text-amber-200"
    >
      <AlertTriangle className="h-3 w-3 shrink-0" />
      <span className="min-w-0 flex-1">
        {ttlSeconds === undefined
          ? t("assistant.runCard.expiredNoLifetime")
          : t("assistant.runCard.expired", { lifetime: lifetimeText(t, ttlSeconds) })}
      </span>
      {onGenerateAgain ? (
        <Button type="button" size="xs" onClick={onGenerateAgain}>
          <RotateCcw />
          {t("assistant.runCard.generateAgain")}
        </Button>
      ) : null}
    </div>
  )
}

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
function LiveSpecDrivenCard({
  liveKey,
  fallback,
  isStreaming,
  labRun,
  onPushToGithub,
  onGenerateAgain,
  onOpenPullRequest,
  onBuildPlan,
  onSplitPlan,
  labCollapsed,
  onResume,
  testApp,
}: {
  liveKey: string
  fallback: SpecDrivenMessageState
  isStreaming: boolean
  labRun?: LabRunDetails
  onPushToGithub?: (runId: string) => void
  onGenerateAgain?: () => void
  onOpenPullRequest?: LabChangeAction
  onBuildPlan?: LabChangeAction
  /** A lab plan card\'s "Split into issues"; hidden when omitted. */
  onSplitPlan?: LabChangeAction
  /** A lab run card that is not the conversation's latest: shown folded, with a button to open it. */
  labCollapsed?: boolean
  onResume?: (runId: string) => void
  testApp?: SpecDrivenTestApp
}) {
  const live = useAppSelector((state) => selectLiveSpecDrivenRun(state, liveKey))
  const specDriven = live ?? fallback
  return (
    <SpecDrivenCard
      specDriven={specDriven}
      isStreaming={isStreaming || specDriven.status === "running"}
      labRun={labRun}
      onPushToGithub={onPushToGithub}
      onGenerateAgain={onGenerateAgain}
      onOpenPullRequest={onOpenPullRequest}
      onBuildPlan={onBuildPlan}
      onSplitPlan={onSplitPlan}
      labCollapsed={labCollapsed}
      onResume={onResume}
      testApp={testApp}
    />
  )
}

function SpecDrivenCard({
  specDriven,
  isStreaming,
  labRun,
  onStop,
  onPushToGithub,
  onGenerateAgain,
  onOpenPullRequest,
  onBuildPlan,
  onSplitPlan,
  labCollapsed,
  onResume,
  testApp,
}: {
  specDriven: SpecDrivenMessageState
  isStreaming: boolean
  /** A lab card's report, cost, pull requests and note proposals (`Message.labRun`). */
  labRun?: LabRunDetails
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
  /** A lab build card's "Push to the pull requests"; without it neither that nor "Open pull request" shows. */
  onOpenPullRequest?: LabChangeAction
  /** A lab plan card's "Build this plan"; hidden when omitted. */
  onBuildPlan?: LabChangeAction
  /** A lab plan card\'s "Split into issues"; hidden when omitted. */
  onSplitPlan?: LabChangeAction
  /** A lab run card that is not the conversation's latest: shown folded, with a button to open it. */
  labCollapsed?: boolean
  /** Offered on an interrupted run the server kept (`resumable`). */
  onResume?: (runId: string) => void
  /** Offers the run's app as the test app: "Try the app" without one, "Update the test app anyway" for a run with problems. */
  testApp?: SpecDrivenTestApp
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
    checklist,
    warnings,
    text,
    noteStart,
    status,
    resumable,
    incomplete,
    incompleteReason,
    blockerCount,
    notConfirmedCount,
    unverified,
    unverifiedReason,
    checksOff,
    droppedEvents,
    lostEvents,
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
    updatedModel,
    detPct,
    aiPct,
    modPct,
    tokenUsage,
    deterministic,
    deterministicBlob,
    lab,
    isLabRun,
    stoppedByUser,
    finishedEarly,
  } = specDriven

  const [stopRequested, setStopRequested] = useState(false)
  const [finishRequested, setFinishRequested] = useState(false)
  const [finishFailed, setFinishFailed] = useState(false)
  const finishNowOffered = useFinishNowOffered()
  const [redownloadState, setRedownloadState] = useState<
    "idle" | "busy" | "failed"
  >("idle")
  // The run no longer auto-saves the artifact (consent fix). Track
  // whether the user has saved it yet so the button reads "Download"
  // before the first save and "Download again" afterwards.
  const [hasDownloaded, setHasDownloaded] = useState(false)
  // Completed runs collapse to a compact line, but the phase/tool-call timeline
  // stays available behind a toggle so users can still see what the agent did.
  const [showSteps, setShowSteps] = useState(false)
  // The file-provenance badge is a disclosure (a hover-only tooltip wasn't
  // discoverable): clicking it toggles an inline breakdown of the
  // deterministic / AI-refined / AI-authored split plus the raw token count.
  const [showSplit, setShowSplit] = useState(false)
  const [showEarlierNotes, setShowEarlierNotes] = useState(false)
  // "View files": mounted on first open, then kept so the unpacked project
  // survives closing and reopening the dialog.
  const [viewFiles, setViewFiles] = useState(false)
  const [viewerUsed, setViewerUsed] = useState(false)
  const openViewer = () => {
    setViewerUsed(true)
    setViewFiles(true)
  }

  const handleStop = () => {
    if (!runId || stopRequested) return
    setStopRequested(true)
    if (onStop) {
      onStop(runId)
      return
    }
    // If the cancel request fails the run keeps streaming; re-enable Stop so the user can retry.
    // A lab run's cancel route needs the lab user's session.
    const githubSession = isLabRun || lab ? getGitHubAuthState().session : null
    const cancelled = githubSession ? cancelSpecDrivenRun(runId, { githubSession }) : cancelSpecDrivenRun(runId)
    void cancelled.then((accepted) => {
      if (!accepted) setStopRequested(false)
    })
  }

  // "Finish now": the run stops working at its next step and runs its final checks on what it has.
  const handleFinish = () => {
    if (!runId || finishRequested) return
    setFinishRequested(true)
    setFinishFailed(false)
    // A lost request leaves the run working: offer the button again and say so.
    // A lab run's routes need the lab user's session, as its Stop does.
    const githubSession = isLabRun || lab ? getGitHubAuthState().session : null
    void finishSpecDrivenRun(runId, { githubSession }).then((accepted) => {
      if (accepted) return
      setFinishRequested(false)
      setFinishFailed(true)
    })
  }

  const handleRedownload = async () => {
    if (!runId || !fileName || redownloadState === "busy") return
    setRedownloadState("busy")
    const result = await fetchAndSaveSpecDrivenArtifact(
      runId,
      fileName,
      isZip === true
    )
    setRedownloadState(result.ok ? "idle" : "failed")
    if (result.ok) {
      track("spec_result_downloaded", { is_zip: isZip === true, again: hasDownloaded, size_bytes: result.sizeBytes })
      setHasDownloaded(true)
    } else {
      track("spec_result_download_failed", { is_zip: isZip === true, again: hasDownloaded })
    }
  }

  // Deterministic runs hold the artifact in-hand (no server run id), so the
  // Download button saves the blob directly instead of re-fetching by run id.
  const handleDeterministicDownload = () => {
    if (!deterministicBlob) return
    // Opt-in research telemetry (no-op unless the tab was opened with
    // `?pilot=<label>`). This click never reaches the shared fetch helper,
    // so it is recorded here.
    emitDeliveryEvent("download", runId || undefined)
    try {
      downloadFile(deterministicBlob, fileName || "generated_code.zip", deterministicBlob.type || "application/zip")
      track("spec_result_downloaded", { is_zip: true, again: hasDownloaded, size_bytes: deterministicBlob.size })
      setHasDownloaded(true)
    } catch {
      track("spec_result_download_failed", { is_zip: true, again: hasDownloaded })
      setRedownloadState("failed")
    }
  }
  const canDetDownload = status === "done" && deterministic === true && deterministicBlob instanceof Blob
  // A deterministic run has no server run to push: store its file as one
  // first, then open the same "Save to GitHub" dialog a Spec-Driven run gets.
  const [preparingPush, setPreparingPush] = useState(false)
  const handleDeterministicPush = async () => {
    if (!deterministicBlob || !onPushToGithub || preparingPush) return
    setPreparingPush(true)
    try {
      const pushRunId = await storeGeneratedCodeForPush(deterministicBlob, fileName || "generated_code.zip")
      if (pushRunId) onPushToGithub(pushRunId)
    } finally {
      setPreparingPush(false)
    }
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
  // Once the final checks have begun there is nothing left to cut short.
  const checksBegun = phases.some((phase) => phase.phase === "validate")
  // The action in flight, named in the running card's activity strip. One made
  // before the current step started is over: the step is what runs now.
  const lastPhase = phases[phases.length - 1]
  const lastCall = lastPhase?.toolCalls.slice(-1)[0]
  const toolCallCount = phases.reduce((n, p) => n + p.toolCalls.length, 0)
  const lastAction = lastCall && (!step || toolCallCount > step.toolCallsBefore)
    ? describeToolCall(lastCall.tool, lastCall.detail, lastCall.summary)
    : null
  // A lab run's Stop: the card says so until the run ends. A `check` row with no
  // tool call after it is a check still running, which the stop interrupts.
  const labStopping = status === "running" && stopRequested && Boolean(isLabRun || lab)
  const runningCheck =
    lastPhase?.phase === "check" && lastPhase.toolCalls.length === 0
      ? lastPhase.message || lastPhase.label
      : ""
  // A lab run changes branches on the server; it has no artifact to download, view or push.
  // How long the current step has run, from the server's cost heartbeat (so it
  // freezes if the stream dies). Shown once a step is long enough to wonder about.
  const stepSeconds =
    step && typeof step.startedAt === "number" && typeof elapsedSeconds === "number"
      ? Math.max(0, elapsedSeconds - step.startedAt)
      : undefined
  // Prose written before the current step is finished: no typing cursor on it.
  const proseIsLive = !step || text.length > step.textBefore
  // Cards saved before notes were tracked have no start: all their text is one note.
  const earlierNotes = text.slice(0, noteStart ?? 0).trim()
  const latestNote = earlierNotes ? text.slice(noteStart) : text
  const serverResult =
    status === "done" &&
    !lab &&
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
    // A stopped run's checks ran only if it had reached them.
    const stoppedDuringChecks = stoppedByUser === true && phases.some((phase) => phase.phase === "validate")
    // A clean run updates an existing test app by itself (useSpecDrivenTrigger's `done`); the first test app,
    // a public link, only ever comes from this click.
    // As the automatic update decides: the real blockers where the backend tells them apart.
    const testAppBlockers =
      unresolvedBlockerCount({
        incomplete: isIncomplete,
        blockerCount,
        notConfirmedCount,
        unresolvedBlockerCount: specDriven.unresolvedBlockerCount,
        unverified: isUnverified,
      }) ?? blockerCount ?? 0
    const testAppAction =
      testApp && canRedownload && runId && !deterministic
        ? !testApp.hasApp
          ? "try"
          : isIncomplete || testAppBlockers > 0
            ? "update"
            : null
        : null
    return (
      <div className="w-full overflow-hidden rounded-lg border border-border/60 bg-muted/40 text-sm">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 px-3 pb-1 pt-2.5 text-xs">
          {stoppedByUser ? (
            <Square className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
          ) : unenforcedCount > 0 ? (
            <ShieldAlert className="h-3.5 w-3.5 shrink-0 text-red-600 dark:text-red-400" />
          ) : isIncomplete || isUnverified || hasBlockers ? (
            <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-600" />
          ) : lab ? (
            <FlaskConical className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
          ) : (
            <Sparkles className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
          )}
          {lab ? (
            <span className="text-[11px] text-muted-foreground">
              {t("lab.title", { defaultValue: "BESSER Bootstrapped" })} ·
            </span>
          ) : null}
          <span className="text-sm font-medium text-foreground">
            {lab ? (
              <Suspense fallback={t("lab.title", { defaultValue: "BESSER Bootstrapped" })}>
                <LabRunTitle lab={lab} />
              </Suspense>
            ) : stoppedByUser
              ? t("assistant.runCard.stoppedTitle")
              : unenforcedCount > 0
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
            <span className="text-[11px] font-semibold text-red-700 dark:text-red-400">
              · {unenforcedCount} rule{unenforcedCount === 1 ? "" : "s"} not
              enforced
            </span>
          ) : null}
          {unresolved > 0 ? (
            <span className="text-[11px] text-amber-700 dark:text-amber-400">
              · {unresolved} unresolved blocker{unresolved === 1 ? "" : "s"}
            </span>
          ) : null}
          {!splitsNotConfirmed && !isIncomplete && (blockerCount ?? 0) > 0 ? (
            <span className="text-[11px] text-muted-foreground">
              · {blockerCount} could not be verified
            </span>
          ) : null}
          {splitsNotConfirmed && !isUnverified && (notConfirmedCount ?? 0) > 0 ? (
            <span className="text-[11px] text-muted-foreground">
              · {notConfirmedCount} could not be confirmed
            </span>
          ) : null}
          {generatorUsed ? (
            <span className="font-mono text-[11px] text-muted-foreground">
              · {generatorUsed}
            </span>
          ) : null}
          {typeof fileCount === "number" && fileCount > 0 ? (
            <span className="text-[11px] text-muted-foreground">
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
              className={cn(badgeVariants({ variant: "outline", size: "sm" }), "gap-1 border-border font-mono text-[11px] font-medium text-muted-foreground hover:bg-muted hover:text-foreground")}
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
              className={cn(badgeVariants({ variant: "soft", size: "sm" }), "gap-1 font-mono text-[11px]")}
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
              className="inline-flex items-center gap-1 rounded-full border border-border/60 bg-background/60 px-2 py-0.5 font-mono text-[11px] font-medium text-muted-foreground"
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
            <span className="text-[11px] text-muted-foreground">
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
              <span className="text-[11px] text-red-600 dark:text-red-400">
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
            {testAppAction && runId && testApp ? (
              <Button
                type="button"
                size="xs"
                variant={testAppAction === "try" ? "default" : "outline"}
                onClick={() => testApp.onDeploy(runId)}
                title={testAppAction === "update" ? t("deploy.testLink.updateAnywayHint") : undefined}
              >
                <AppWindow />
                {testAppAction === "try" ? t("deploy.testLink.tryApp") : t("deploy.testLink.updateAnyway")}
              </Button>
            ) : null}
          </span>
        </div>
        {lab ? (
          <Suspense fallback={null}>
            <LabRunResult lab={lab} details={labRun} onOpenPullRequest={onOpenPullRequest} onBuildPlan={onBuildPlan} onSplitPlan={onSplitPlan} collapsed={labCollapsed} />
          </Suspense>
        ) : null}
        {stoppedByUser ? (
          <p className="border-t border-border/40 px-3 py-2 text-xs text-foreground">
            {t(stoppedDuringChecks ? "assistant.runCard.stoppedDuringChecks" : "assistant.runCard.stoppedBeforeChecks")}
          </p>
        ) : null}
        {finishedEarly && !stoppedByUser ? (
          <p className="border-t border-border/40 px-3 py-2 text-xs text-foreground">
            {t("assistant.runCard.finishedEarly")}
          </p>
        ) : null}
        {checklist ? <SpecDrivenChecklist items={checklist} /> : null}
        {runMode === "modify" && !lab ? (
          <RunChangesSummary
            modelChanges={modelChanges ?? []}
            changedFiles={changedFiles ?? []}
            changedFileCount={changedFileCount ?? changedFiles?.length ?? 0}
          />
        ) : null}
        {updatedModel && runId && !resultExpired ? (
          <RunModelOfferPanel
            runId={runId}
            changes={updatedModel.changes}
            wholeResult={!isIncomplete && stoppedByUser !== true}
          />
        ) : null}
        {/* What the app actually enforces. Absent on older / interrupted
            runs — the compact summary above then stands on its own. */}
        {verification ? (
          <SpecDrivenVerificationPanel verification={verification} />
        ) : null}
        {/* Switched off by the server's configuration: a fact, not a finding of this run. */}
        {checksOff && checksOff.length > 0 ? (
          <p className="border-t border-border/40 px-3 py-1.5 text-[11px] text-muted-foreground">
            {t("assistant.chatKit.verification.checksOff", {
              defaultValue: "Not checked on this server: {{checks}}",
              checks: checksOff.join(", "),
            })}
          </p>
        ) : null}

        {droppedEvents && droppedEvents > 0 ? (
          <p className="border-t border-border/40 px-3 py-1.5 text-[11px] text-muted-foreground">
            {t("assistant.runCard.droppedEvents", {
              defaultValue: "Some live text updates were skipped. The final result is not affected.",
            })}
          </p>
        ) : null}
        {lostEvents && lostEvents > 0 ? (
          <p className="border-t border-border/40 px-3 py-1.5 text-xs text-amber-700 dark:text-amber-400">
            {t("assistant.runCard.lostEvents", {
              defaultValue: "Some progress updates could not be shown. The final result and the download are not affected; reopen the run to see its recorded outcome.",
            })}
          </p>
        ) : null}
        {isIncomplete && incompleteReason && !warnings.some((warning) => warning.code === "INCOMPLETE") ? (
          <p className="border-t border-border/40 px-3 py-2 text-xs text-amber-700 dark:text-amber-400">
            {incompleteReason}
          </p>
        ) : null}
        {isUnverified && unverifiedReason ? (
          <p className="border-t border-border/40 px-3 py-2 text-xs text-amber-700 dark:text-amber-400">
            {unverifiedReason}
          </p>
        ) : null}

        {/* File-count provenance for this run, not a readiness/coverage score. */}
        {showSplit && !deterministic && typeof detPct === "number" ? (
          <div className="border-t border-border/40 bg-background/40 px-3 py-2 text-[11px] text-muted-foreground">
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
            <p className="mt-1 text-[11px]">
              File counts, not requirements coverage or correctness. Earlier-run edits may be included in the scaffold.
            </p>
            {/* Honest token accounting. Lead with ACTIVE = fresh input +
                output (the real work / cost), show cached context as a
                secondary throughput number, and never lead with the cumulative
                total that re-counts re-sent context. Falls back to a short note
                when the provider reported no split. */}
            {tokenUsage ? (
              <div className="mt-1.5 border-t border-border/30 pt-1.5">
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
                  <div className="text-[11px] text-muted-foreground/80">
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
              <div className="mt-1 text-[11px] italic text-muted-foreground/80">
                File provenance does not measure token savings; unchanged files may still have been read by the agent.
              </div>
            )}
          </div>
        ) : null}

        {/* Run timeline — hidden by default, revealed via "Show steps" so users
            can still inspect the phases and tool calls after the run ends. */}
        {showSteps && phases.length > 0 ? (
          <ol className="flex flex-col border-t border-border/40">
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
          <div className="border-t border-border/40 bg-background/40 px-3 py-2 text-xs text-muted-foreground">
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
    <div className="w-full overflow-hidden rounded-lg border border-border/60 bg-muted/40 text-sm">
      {/* Header */}
      <div className="border-b border-border/60 bg-muted/60 px-3 py-2 text-xs">
        <div className="flex items-center gap-2">
          <Sparkles className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
          <span className="min-w-0 truncate font-medium text-foreground">
            {isLabRun || lab ? t("lab.title", { defaultValue: "BESSER Bootstrapped" }) : "Spec-Driven Agent"}
          </span>
          <span className="ml-auto">
            <SpecDrivenStatusPill status={status} stopping={labStopping} />
          </span>
        </div>
        {provider || runId ? (
          <div className="mt-0.5 flex min-w-0 items-center gap-1.5 pl-[22px] text-[11px] text-muted-foreground">
            {provider ? (
              <span className="min-w-0 truncate">
                {provider}
                {model ? ` / ${model}` : ""}
              </span>
            ) : null}
            {provider && runId ? <span aria-hidden>·</span> : null}
            {runId ? (
              <span className="shrink-0 font-mono" title={runId}>
                {runId.slice(0, 8)}…
              </span>
            ) : null}
          </div>
        ) : null}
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
      {labStopping ? (
        <div
          role="status"
          className="flex flex-wrap items-center gap-x-2 gap-y-0.5 border-t border-border/40 bg-background/40 px-3 py-2 text-xs text-amber-700 dark:text-amber-400"
        >
          <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" />
          <span>
            {runningCheck
              ? t("lab.runCard.stoppingCheck", {
                  defaultValue: "Stopping. The running check, {{check}}, is being interrupted.",
                  check: runningCheck,
                })
              : t("lab.runCard.stoppingStep", {
                  defaultValue: "Stopping. The lab agent stops once its current step ends.",
                })}
          </span>
        </div>
      ) : status === "running" ? (
        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 border-t border-border/40 bg-background/40 px-3 py-2 text-xs">
          <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-muted-foreground" />
          <span className="min-w-0 font-medium text-foreground">{step ? step.message : "Working…"}</span>
          {stepSeconds !== undefined && stepSeconds >= STEP_SECONDS_SHOWN_FROM ? (
            <span className="font-mono text-[11px] tabular-nums text-muted-foreground">
              · {t("assistant.runTrace.stepElapsed", { duration: formatDuration(stepSeconds) })}
            </span>
          ) : null}
          {typeof elapsedSeconds === "number" && elapsedSeconds >= 45 ? (
            <span className="w-full pl-[22px] text-[11px] text-muted-foreground">
              Big steps can take a few minutes — the timer keeps moving while
              it's running.
            </span>
          ) : null}
          <RunNotifyControl />
          {lastAction ? (
            <span className="flex w-full min-w-0 gap-2 font-mono text-[11px] text-muted-foreground">
              <span className="shrink-0 font-medium text-brand">{lastAction.verb}</span>
              <span className="truncate">{lastAction.target}</span>
            </span>
          ) : null}
        </div>
      ) : null}

      {checklist ? <SpecDrivenChecklist items={checklist} /> : null}

      {/* Warnings / notices, styled by severity */}
      <SpecDrivenNoticeList warnings={warnings} />

      {status === "error" && resumable && onResume && runId ? (
        <div className="flex flex-wrap items-center gap-2 border-t border-border/60 bg-muted/60 px-3 py-1.5 text-xs">
          <span className="min-w-0 flex-1 text-muted-foreground">{t("assistant.runCard.resumeHint")}</span>
          <Button type="button" size="xs" onClick={() => onResume(runId)}>
            <RotateCcw />
            {t("assistant.runCard.resume")}
          </Button>
        </div>
      ) : null}

      {/* LLM prose: the latest note; what the agent wrote before its last action is folded. */}
      {text ? (
        <div className="border-t border-border/60 bg-background/40 px-3 py-2">
          {earlierNotes ? (
            <button
              type="button"
              className="mb-1 flex items-center gap-1 text-[11px] font-medium text-muted-foreground hover:text-foreground"
              aria-expanded={showEarlierNotes}
              onClick={() => setShowEarlierNotes((shown) => !shown)}
            >
              <ChevronRight className={cn("h-3 w-3 transition-transform", showEarlierNotes && "rotate-90")} />
              {t(showEarlierNotes ? "assistant.runCard.hideEarlierNotes" : "assistant.runCard.showEarlierNotes")}
            </button>
          ) : null}
          {earlierNotes && showEarlierNotes ? <MarkdownRenderer>{earlierNotes}</MarkdownRenderer> : null}
          <MarkdownRenderer>{latestNote}</MarkdownRenderer>
          {isStreaming && proseIsLive ? <StreamingCursor /> : null}
        </div>
      ) : null}

      {/* Footer: live cost/runtime meter + run controls */}
      {showFooter ? (
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 border-t border-border/60 bg-muted/60 px-3 py-1.5 text-xs">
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
              <span className="text-[11px] text-red-600 dark:text-red-400">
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
            {showStop && finishNowOffered ? (
              <Button
                type="button"
                size="xs"
                variant="outline"
                onClick={handleFinish}
                disabled={finishRequested || stopRequested || checksBegun}
                title={t(checksBegun ? "assistant.runCard.finishNowChecksBegun" : "assistant.runCard.finishNowHint")}
              >
                <FastForward />
                {finishRequested ? t("assistant.runCard.finishing") : t("assistant.runCard.finishNow")}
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
          {showStop && finishRequested && !checksBegun ? (
            <p className="w-full text-[11px] text-muted-foreground">{t("assistant.runCard.finishingNote")}</p>
          ) : null}
          {showStop && finishFailed && !finishRequested && !stopRequested && !checksBegun ? (
            <p className="w-full text-[11px] text-red-600 dark:text-red-400">{t("assistant.runCard.finishNowFailed")}</p>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}

function ToolCall({
  toolInvocations,
}: Pick<ChatMessageProps, "toolInvocations">) {
  const { t } = useTranslation()
  if (!toolInvocations?.length) return null

  return (
    <div className="flex flex-col items-start gap-2">
      {toolInvocations.map((invocation, index) => {
        const isCancelled =
          invocation.state === "result" &&
          invocation.result.__cancelled === true

        if (isCancelled) {
          return (
            <div
              key={index}
              className="flex items-center gap-2 rounded-lg border border-border/60 bg-muted/50 px-3 py-2 text-sm text-muted-foreground"
            >
              <Ban className="h-4 w-4" />
              <span>
                {t("assistant.chatKit.toolCancelled")}{" "}
                <span className="font-mono">
                  {"`"}
                  {invocation.toolName}
                  {"`"}
                </span>
              </span>
            </div>
          )
        }

        switch (invocation.state) {
          case "partial-call":
          case "call":
            return (
              <div
                key={index}
                className="flex items-center gap-2 rounded-lg border border-primary/20 bg-primary/5 px-3 py-2 text-sm text-muted-foreground"
              >
                <Terminal className="h-4 w-4 text-primary/70" />
                <span>
                  {t("assistant.chatKit.toolCalling")}{" "}
                  <span className="font-mono">
                    {"`"}
                    {invocation.toolName}
                    {"`"}
                  </span>
                  ...
                </span>
                <Loader2 className="h-3 w-3 animate-spin text-primary" />
              </div>
            )
          case "result":
            return (
              <div
                key={index}
                className="flex flex-col gap-1.5 rounded-lg border border-border/60 bg-muted/50 px-3 py-2 text-sm"
              >
                <div className="flex items-center gap-2 text-muted-foreground">
                  <Code2 className="h-4 w-4 text-primary/60" />
                  <span>
                    {t("assistant.chatKit.toolResultFrom")}{" "}
                    <span className="font-mono">
                      {"`"}
                      {invocation.toolName}
                      {"`"}
                    </span>
                  </span>
                </div>
                <pre className="overflow-x-auto whitespace-pre-wrap text-foreground">
                  {JSON.stringify(invocation.result, null, 2)}
                </pre>
              </div>
            )
          default:
            return null
        }
      })}
    </div>
  )
}

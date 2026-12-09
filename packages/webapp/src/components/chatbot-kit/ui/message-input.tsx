import React, { useEffect, useRef, useState } from "react"
import { AnimatePresence, motion } from "framer-motion"
import { ArrowUp, Info, Loader2, Mic, Paperclip, Square, X } from "lucide-react"
import { omit } from "remeda"
import { useTranslation } from "react-i18next"

import { cn } from "@/lib/utils"
import { useAudioRecording } from "@/components/chatbot-kit/hooks/use-audio-recording"
import { useAutosizeTextArea } from "@/components/chatbot-kit/hooks/use-autosize-textarea"
import { AudioVisualizer } from "@/components/chatbot-kit/ui/audio-visualizer"
import { Button } from "@/components/ui/button"
import { FilePreview } from "@/components/chatbot-kit/ui/file-preview"
import { InterruptPrompt } from "@/components/chatbot-kit/ui/interrupt-prompt"
import { shouldAttachPaste } from "@/components/chatbot-kit/ui/paste-routing"

/** The chat path's own message cap — a paste longer than this cannot be sent
 * as text, so it becomes a file whatever its shape. Keep in sync with
 * `maxMessageLength` in the assistant's rate limiter. */

interface MessageInputBaseProps
  extends React.TextareaHTMLAttributes<HTMLTextAreaElement> {
  value: string
  submitOnEnter?: boolean
  stop?: () => void
  isGenerating: boolean
  enableInterrupt?: boolean
  transcribeAudio?: (blob: Blob) => Promise<string>
  /** Called with the raw audio blob when a voice recording finishes. */
  onVoiceSend?: (blob: Blob) => void
  /** Optional: last user-sent message text, used for Up-arrow recall. */
  lastSentMessage?: string
  /** Optional: callback to set the input value externally (for keyboard shortcuts). */
  onValueChange?: (value: string) => void
  /** Optional: a bar inside the box, bottom left; the action buttons then sit bottom right. */
  footer?: React.ReactNode
}

interface MessageInputWithoutAttachmentProps extends MessageInputBaseProps {
  allowAttachments?: false
}

interface MessageInputWithAttachmentsProps extends MessageInputBaseProps {
  allowAttachments: true
  files: File[] | null
  setFiles: React.Dispatch<React.SetStateAction<File[] | null>>
}

type MessageInputProps =
  | MessageInputWithoutAttachmentProps
  | MessageInputWithAttachmentsProps

export function MessageInput({
  placeholder,
  className,
  onKeyDown: onKeyDownProp,
  submitOnEnter = true,
  stop,
  isGenerating,
  enableInterrupt = true,
  transcribeAudio,
  onVoiceSend,
  lastSentMessage,
  onValueChange,
  footer,
  ...props
}: MessageInputProps) {
  const { t } = useTranslation()
  const resolvedPlaceholder = placeholder ?? t("assistant.composer.placeholder")
  const [isDragging, setIsDragging] = useState(false)
  const [showInterruptPrompt, setShowInterruptPrompt] = useState(false)

  const {
    isListening,
    isSpeechSupported,
    isRecording,
    isTranscribing,
    audioStream,
    recordingSecondsLeft,
    toggleListening,
    stopRecording,
  } = useAudioRecording({
    transcribeAudio,
    onTranscriptionComplete: (text) => {
      props.onChange?.({ target: { value: text } } as any)
    },
    onVoiceSend,
  })

  useEffect(() => {
    if (!isGenerating) {
      setShowInterruptPrompt(false)
    }
  }, [isGenerating])

  const addFiles = (files: File[] | null) => {
    if (props.allowAttachments) {
      props.setFiles((currentFiles) => {
        if (currentFiles === null) {
          return files
        }

        if (files === null) {
          return currentFiles
        }

        return [...currentFiles, ...files]
      })
    }
  }

  const onDragOver = (event: React.DragEvent) => {
    if (props.allowAttachments !== true) return
    event.preventDefault()
    setIsDragging(true)
  }

  const onDragLeave = (event: React.DragEvent) => {
    if (props.allowAttachments !== true) return
    event.preventDefault()
    setIsDragging(false)
  }

  const onDrop = (event: React.DragEvent) => {
    setIsDragging(false)
    if (props.allowAttachments !== true) return
    event.preventDefault()
    const dataTransfer = event.dataTransfer
    if (dataTransfer.files.length) {
      addFiles(Array.from(dataTransfer.files))
    }
  }

  const onPaste = (event: React.ClipboardEvent) => {
    const items = event.clipboardData?.items
    if (!items) return

    const text = event.clipboardData.getData("text")
    // Route on WHAT was pasted, not just how long it is: a length cut-off sent
    // ordinary prose — a requirements brief is the core input of a spec-driven
    // tool — down the narrower file-conversion path. See `shouldAttachPaste`.
    if (text && shouldAttachPaste(text) && props.allowAttachments) {
      event.preventDefault()
      const blob = new Blob([text], { type: "text/plain" })
      const file = new File([blob], t("assistant.chatKit.pastedText"), {
        type: "text/plain",
        lastModified: Date.now(),
      })
      addFiles([file])
      return
    }

    const files = Array.from(items)
      .map((item) => item.getAsFile())
      .filter((file) => file !== null)

    if (props.allowAttachments && files.length > 0) {
      addFiles(files)
    }
  }

  const onKeyDown = (event: React.KeyboardEvent<HTMLTextAreaElement>) => {
    // An IME is composing (CJK input, dead keys): Enter/Escape belong to it.
    if (event.nativeEvent.isComposing || event.keyCode === 229) return

    // Escape steps out of the composer without discarding the draft. It is
    // only consumed (preventDefault) when there was something to step out of,
    // so on an empty composer it still reaches the surface (closes the sheet).
    if (event.key === "Escape") {
      if (showInterruptPrompt) {
        event.preventDefault()
        setShowInterruptPrompt(false)
      } else if (
        props.value ||
        (props.allowAttachments && props.files?.length)
      ) {
        event.preventDefault()
        event.currentTarget.blur()
      }
      onKeyDownProp?.(event)
      return
    }

    // Up arrow when input is empty to recall the last sent message
    if (event.key === "ArrowUp" && !props.value && lastSentMessage) {
      event.preventDefault()
      if (onValueChange) {
        onValueChange(lastSentMessage)
      } else {
        props.onChange?.({
          target: { value: lastSentMessage },
        } as React.ChangeEvent<HTMLTextAreaElement>)
      }
      return
    }

    if (submitOnEnter && event.key === "Enter" && !event.shiftKey) {
      event.preventDefault()

      if (isGenerating && stop && enableInterrupt) {
        if (showInterruptPrompt) {
          stop()
          setShowInterruptPrompt(false)
          event.currentTarget.form?.requestSubmit()
        } else if (
          props.value ||
          (props.allowAttachments && props.files?.length)
        ) {
          setShowInterruptPrompt(true)
          return
        }
      }

      event.currentTarget.form?.requestSubmit()
    }

    onKeyDownProp?.(event)
  }

  const textAreaRef = useRef<HTMLTextAreaElement>(null)

  const showFileList =
    props.allowAttachments && props.files && props.files.length > 0

  useAutosizeTextArea({
    ref: textAreaRef,
    maxHeight: 240,
    borderWidth: 1,
    dependencies: [props.value, showFileList],
  })

  return (
    // overflow-hidden keeps the recording / interrupt prompts inside the box; the 3px
    // padding (offset by the negative margin) leaves room for the focus halo.
    <div
      className="relative -m-[3px] flex w-[calc(100%+6px)] overflow-hidden p-[3px]"
      onDragOver={onDragOver}
      onDragLeave={onDragLeave}
      onDrop={onDrop}
    >
      {enableInterrupt && (
        <InterruptPrompt
          isOpen={showInterruptPrompt}
          close={() => setShowInterruptPrompt(false)}
        />
      )}

      <RecordingPrompt
        isVisible={isRecording}
        onStopRecording={stopRecording}
        secondsLeft={recordingSecondsLeft}
      />

      <div className="relative flex w-full items-center space-x-2">
        <div className="relative flex-1">
          <textarea
            aria-label={t("assistant.chatKit.promptAriaLabel")}
            placeholder={resolvedPlaceholder}
            ref={textAreaRef}
            onPaste={onPaste}
            onKeyDown={onKeyDown}
            className={cn(
              "relative z-10 w-full grow resize-none rounded-xl border border-input bg-background p-3 text-sm ring-offset-background transition-[color,border-color,box-shadow] placeholder:text-muted-foreground focus-visible:border-brand focus-visible:shadow-[0_0_0_3px_hsl(var(--brand)/0.15)] focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-50",
              // block: an inline textarea leaves a line-height gap under it, which would
              // drop the bar's controls off its bottom edge.
              footer ? "block pb-14" : "pr-32",
              showFileList && (footer ? "pb-28" : "pb-16"),
              className
            )}
            {...(props.allowAttachments
              ? omit(props, ["allowAttachments", "files", "setFiles"])
              : omit(props, ["allowAttachments"]))}
          />

          {showFileList && (
            <div className={cn("pointer-events-none absolute inset-x-3 z-20 overflow-x-auto py-3 [&::-webkit-scrollbar]:hidden [-ms-overflow-style:none] [scrollbar-width:none]", footer ? "bottom-11" : "bottom-0")}>
              <div className="flex space-x-3 [&>*]:pointer-events-auto">
                <AnimatePresence mode="popLayout">
                  {props.files?.map((file) => {
                    return (
                      <FilePreview
                        key={file.name + String(file.lastModified)}
                        file={file}
                        onRemove={() => {
                          props.setFiles((files) => {
                            if (!files) return null

                            const filtered = Array.from(files).filter(
                              (f) => f !== file
                            )
                            if (filtered.length === 0) return null
                            return filtered
                          })
                        }}
                      />
                    )
                  })}
                </AnimatePresence>
              </div>
            </div>
          )}
        </div>
      </div>

      {footer && (
        <div className="absolute bottom-3 left-3 z-20 flex h-8 min-w-0 max-w-[calc(100%-9rem)] items-center gap-2">
          {footer}
        </div>
      )}

      <div className={cn("absolute right-3 z-20 flex gap-2", footer ? "bottom-3" : "top-3")}>
        {props.allowAttachments && (
          <Button
            type="button"
            size="icon"
            variant={footer ? "ghost" : "outline"}
            className={cn("h-8 w-8 hover:border-primary/40 hover:text-primary", footer && "text-muted-foreground")}
            aria-label={t("assistant.chatKit.attachFile")}
            onClick={async () => {
              const files = await showFileUploadDialog()
              addFiles(files)
            }}
          >
            <Paperclip className="h-4 w-4" />
          </Button>
        )}
        {isSpeechSupported && (
          <Button
            type="button"
            variant={footer ? "ghost" : "outline"}
            className={cn("h-8 w-8 hover:border-primary/40 hover:text-primary", footer && "text-muted-foreground")}
            aria-label={isListening ? t("assistant.chatKit.stopAndSendVoice") : t("assistant.chatKit.startVoiceRecording")}
            title={isListening ? t("assistant.chatKit.pressAgainToStop") : t("assistant.chatKit.startVoiceRecording")}
            size="icon"
            onClick={toggleListening}
          >
            <Mic className="h-4 w-4" />
          </Button>
        )}
        {isGenerating && stop ? (
          <Button
            type="button"
            size="icon"
            className="h-8 w-8 bg-brand text-brand-foreground hover:bg-brand-dark"
            aria-label={t("assistant.chatKit.stopGenerating")}
            onClick={stop}
          >
            <Square className="h-3 w-3 animate-pulse motion-reduce:animate-none" fill="currentColor" />
          </Button>
        ) : (
          <Button
            type="submit"
            size="icon"
            className={cn(
              "h-8 w-8 bg-brand text-brand-foreground hover:bg-brand-dark",
              footer
                ? "rounded-lg transition-colors disabled:bg-muted disabled:text-muted-foreground disabled:opacity-100"
                : "transition-opacity disabled:opacity-40"
            )}
            aria-label={t("assistant.chatKit.sendMessage")}
            disabled={props.value === "" || isGenerating}
          >
            <ArrowUp className={footer ? "h-4 w-4" : "h-5 w-5"} />
          </Button>
        )}
      </div>

      {props.allowAttachments && <FileUploadOverlay isDragging={isDragging} />}

      <RecordingControls
        isRecording={isRecording}
        isTranscribing={isTranscribing}
        audioStream={audioStream}
        textAreaRef={textAreaRef}
        secondsLeft={recordingSecondsLeft}
        onStopRecording={stopRecording}
      />
    </div>
  )
}
MessageInput.displayName = "MessageInput"

interface FileUploadOverlayProps {
  isDragging: boolean
}

function FileUploadOverlay({ isDragging }: FileUploadOverlayProps) {
  const { t } = useTranslation()
  return (
    <AnimatePresence>
      {isDragging && (
        <motion.div
          className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center space-x-2 rounded-xl border-2 border-dashed border-primary/40 bg-primary/5 text-sm text-muted-foreground"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.2 }}
          aria-hidden
        >
          <Paperclip className="h-4 w-4" />
          <span>{t("assistant.chatKit.dropFiles")}</span>
        </motion.div>
      )}
    </AnimatePresence>
  )
}

function showFileUploadDialog() {
  const input = document.createElement("input")

  input.type = "file"
  input.multiple = true
  input.accept = "*/*"
  input.click()

  return new Promise<File[] | null>((resolve) => {
    input.onchange = (e) => {
      const files = (e.currentTarget as HTMLInputElement).files

      if (files) {
        resolve(Array.from(files))
        return
      }

      resolve(null)
    }
  })
}

function TranscribingOverlay() {
  const { t } = useTranslation()
  return (
    <motion.div
      className="flex h-full w-full flex-col items-center justify-center rounded-xl bg-background/80 backdrop-blur-sm"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.2 }}
    >
      <div className="relative">
        <Loader2 className="h-8 w-8 animate-spin text-primary" />
        <motion.div
          className="absolute inset-0 h-8 w-8 animate-pulse rounded-full bg-primary/20 motion-reduce:animate-none"
          initial={{ scale: 0.8, opacity: 0 }}
          animate={{ scale: 1.2, opacity: 1 }}
          transition={{
            duration: 1,
            repeat: Infinity,
            repeatType: "reverse",
            ease: "easeInOut",
          }}
        />
      </div>
      <p className="mt-4 text-sm font-medium text-muted-foreground">
        {t("assistant.chatKit.transcribingAudio")}
      </p>
    </motion.div>
  )
}

interface RecordingPromptProps {
  isVisible: boolean
  onStopRecording: () => void
  secondsLeft: number
}

function formatRecordingTime(seconds: number): string {
  const mins = Math.floor(seconds / 60)
  const secs = seconds % 60
  return `${mins}:${secs.toString().padStart(2, "0")}`
}

function RecordingPrompt({ isVisible, onStopRecording, secondsLeft }: RecordingPromptProps) {
  const { t } = useTranslation()
  return (
    <AnimatePresence>
      {isVisible && (
        <motion.div
          initial={{ x: "-50%", y: 0, opacity: 0 }}
          animate={{ x: "-50%", y: -40, opacity: 1, transition: { type: "spring" } }}
          exit={{ x: "-50%", y: 0, opacity: 0 }}
          className="absolute left-1/2 top-0 flex cursor-pointer overflow-hidden whitespace-nowrap rounded-full border bg-background py-1 text-center text-sm text-muted-foreground"
          onClick={onStopRecording}
        >
          <span className="mx-2.5 flex items-center">
            <Info className="mr-2 h-3 w-3" />
            {t("assistant.chatKit.recordingPrompt", { time: formatRecordingTime(secondsLeft) })}
          </span>
        </motion.div>
      )}
    </AnimatePresence>
  )
}

interface RecordingControlsProps {
  isRecording: boolean
  isTranscribing: boolean
  audioStream: MediaStream | null
  textAreaRef: React.RefObject<HTMLTextAreaElement>
  secondsLeft: number
  onStopRecording: () => void
}

function RecordingControls({
  isRecording,
  isTranscribing,
  audioStream,
  textAreaRef,
  secondsLeft,
  onStopRecording,
}: RecordingControlsProps) {
  const { t } = useTranslation()
  // Measured only while an overlay is shown (recording toggles re-render this).
  const textAreaHeight = textAreaRef.current?.offsetHeight ?? 0
  if (isRecording) {
    return (
      <div
        className="absolute inset-[1px] z-50 overflow-hidden rounded-xl"
        style={{ height: textAreaHeight - 2 }}
      >
        <AudioVisualizer
          stream={audioStream}
          isRecording={isRecording}
          onClick={onStopRecording}
        />

        <div className="pointer-events-none absolute inset-x-0 bottom-2 flex justify-center px-2">
          <button
            type="button"
            className="pointer-events-auto inline-flex items-center rounded-full border border-primary/40 bg-background/95 px-3 py-1 text-xs font-medium text-foreground shadow-sm"
            onClick={onStopRecording}
          >
            {t("assistant.chatKit.stopSendVoiceTimer", { time: formatRecordingTime(secondsLeft) })}
          </button>
        </div>
      </div>
    )
  }

  if (isTranscribing) {
    return (
      <div
        className="absolute inset-[1px] z-50 overflow-hidden rounded-xl"
        style={{ height: textAreaHeight - 2 }}
      >
        <TranscribingOverlay />
      </div>
    )
  }

  return null
}

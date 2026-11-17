/**
 * useStreamingResponse -- Streaming state and chunk assembly.
 *
 * Owns:
 *  - `isGenerating` state
 *  - `streamingMessageId` state
 *  - `progressMessage` state
 *  - The `onTyping` handler
 *  - Stream chunk handling (stream_start, stream_chunk, stream_done)
 *  - The isGenerating timeout safety net
 */

import { useEffect, useRef, useState } from 'react';
import type { Message as ChatKitMessage } from '@/components/chatbot-kit/ui/chat-message';
import type { AssistantActionPayload } from '../services';

/** How many recent progress steps to keep visible during a long operation. */
const MAX_PROGRESS_STEPS = 4;

/* ------------------------------------------------------------------ */
/*  Debug timing (shared with orchestrator)                            */
/* ------------------------------------------------------------------ */

interface PendingTimer {
  label: string;
  start: number;
}

/** Module-level debug flag -- matches the orchestrator's DEBUG_TIMING. */
const DEBUG_TIMING = false;

const pendingTimers = new Map<string, PendingTimer>();

export const startTimer = (key: string, label: string) => {
  if (!DEBUG_TIMING) return;
  pendingTimers.set(key, { label, start: performance.now() });
};

export const stopTimer = (key: string): string | null => {
  if (!DEBUG_TIMING) return null;
  const timer = pendingTimers.get(key);
  if (!timer) return null;
  pendingTimers.delete(key);
  const elapsed = performance.now() - timer.start;
  const formatted = elapsed < 1000 ? `${Math.round(elapsed)}ms` : `${(elapsed / 1000).toFixed(2)}s`;
  const msg = `\u23f1 ${timer.label}: ${formatted}`;
  console.log(`[AssistantTiming] ${msg}`);
  return msg;
};

/* ------------------------------------------------------------------ */
/*  Helpers                                                            */
/* ------------------------------------------------------------------ */

const createMessageId = (): string => {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `${Date.now()}-${Math.random().toString(16).slice(2)}`;
};

const toKitMessage = (
  role: 'user' | 'assistant',
  content: string,
  extras?: Partial<
    Pick<ChatKitMessage, 'isProgress' | 'progressStep' | 'progressTotal' | 'isError' | 'isStreaming' | 'injectionType'>
  >,
): ChatKitMessage => ({
  id: createMessageId(),
  role,
  content,
  createdAt: new Date(),
  ...extras,
});

type SetMessages = React.Dispatch<React.SetStateAction<ChatKitMessage[]>>;

/** Append buffered chunks to their streaming messages (one state update). */
export const applyStreamChunks = (prev: ChatKitMessage[], pending: Map<string, string>): ChatKitMessage[] => {
  let next = prev;
  pending.forEach((text, streamId) => {
    const last = next[next.length - 1];
    if (last && last.id === streamId && last.role === 'assistant') {
      next = [...next.slice(0, -1), { ...last, content: last.content + text, isStreaming: true }];
    } else {
      next = [
        ...next,
        { id: streamId, role: 'assistant' as const, content: text, isStreaming: true, createdAt: new Date() },
      ];
    }
  });
  return next;
};

const scheduleFrame = (cb: () => void): (() => void) => {
  if (typeof window !== 'undefined' && typeof window.requestAnimationFrame === 'function') {
    const id = window.requestAnimationFrame(cb);
    return () => window.cancelAnimationFrame(id);
  }
  const id = setTimeout(cb, 16);
  return () => clearTimeout(id);
};

/* ------------------------------------------------------------------ */
/*  Types                                                              */
/* ------------------------------------------------------------------ */

export interface UseStreamingResponseReturn {
  isGenerating: boolean;
  setIsGenerating: React.Dispatch<React.SetStateAction<boolean>>;
  streamingMessageId: string | null;
  setStreamingMessageId: React.Dispatch<React.SetStateAction<string | null>>;
  progressMessage: string;
  setProgressMessage: React.Dispatch<React.SetStateAction<string>>;
  /**
   * The recent sequence of progress steps (most-recent last), capped to the
   * last few. Surfaces render these as an evolving step list so long
   * operations visibly show motion instead of a single flickering line.
   * Clears automatically when `progressMessage` is cleared.
   */
  progressSteps: string[];
  /**
   * Handle streaming-related action payloads (stream_start, stream_chunk,
   * stream_done, progress). Returns `true` if the payload was handled,
   * `false` if it should be processed by the orchestrator.
   */
  handleStreamingAction: (
    payload: AssistantActionPayload,
    setMessages: React.Dispatch<React.SetStateAction<ChatKitMessage[]>>,
  ) => boolean;
  /**
   * Register the onTyping handler on the (shared) assistant client. Returns an
   * unsubscribe so a surface can detach just its own typing handler on unmount
   * without tearing down the shared client's other subscribers.
   */
  registerTypingHandler: (assistantClient: { onTyping: (cb: (typing: boolean) => void) => () => void }) => () => void;
}

/* ------------------------------------------------------------------ */
/*  Hook                                                               */
/* ------------------------------------------------------------------ */

export function useStreamingResponse(): UseStreamingResponseReturn {
  const [isGenerating, setIsGenerating] = useState(false);
  const [streamingMessageId, setStreamingMessageId] = useState<string | null>(null);
  const [progressMessage, setProgressMessage] = useState('');
  const [progressSteps, setProgressSteps] = useState<string[]>([]);

  /* ---- progress-step accumulation ----
   * Mirror `progressMessage` into a short, capped list so the user sees the
   * SEQUENCE of steps ("Thinking… → Generating classes… → Building
   * attributes…") rather than one line that vanishes the instant the next
   * arrives. Driven off `progressMessage` so EVERY clear site (stream_done,
   * onMessage, stopGenerating, clearConversation, the task-queue error path,
   * and injections) resets the steps for free — no extra wiring needed. */
  useEffect(() => {
    if (!progressMessage) {
      setProgressSteps((prev) => (prev.length === 0 ? prev : []));
      return;
    }
    setProgressSteps((prev) => {
      if (prev[prev.length - 1] === progressMessage) return prev; // ignore repeats
      return [...prev, progressMessage].slice(-MAX_PROGRESS_STEPS);
    });
  }, [progressMessage]);

  /* ---- isGenerating timeout safety net ---- */

  useEffect(() => {
    if (!isGenerating) return;
    // 300s: an AI-designed GUI legitimately runs ~80-140s — the old 120s
    // cap made the typing indicator vanish mid-generation. This is only the
    // stuck-spinner safety net; real completion clears it much earlier.
    const timeout = setTimeout(() => {
      setIsGenerating(false);
    }, 300_000);
    return () => clearTimeout(timeout);
  }, [isGenerating]);

  /* ---- stream_chunk batching ----
   * Tokens arrive far faster than the screen refreshes. Buffer them and apply
   * at most one conversation update per animation frame, so a streamed reply
   * re-renders the chat once per frame instead of once per token. */
  const pendingChunksRef = useRef(new Map<string, string>());
  const cancelFlushRef = useRef<(() => void) | null>(null);
  const flushSetMessagesRef = useRef<SetMessages | null>(null);

  const flushChunks = () => {
    cancelFlushRef.current?.();
    cancelFlushRef.current = null;
    const pending = pendingChunksRef.current;
    const setMessages = flushSetMessagesRef.current;
    if (pending.size === 0 || !setMessages) return;
    pendingChunksRef.current = new Map();
    setMessages((prev) => applyStreamChunks(prev, pending));
  };

  // Never drop buffered tokens when the surface unmounts mid-stream.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => () => flushChunks(), []);

  /* ---- handler registration ---- */

  const registerTypingHandler = (assistantClient: {
    onTyping: (cb: (typing: boolean) => void) => () => void;
  }): (() => void) => {
    return assistantClient.onTyping((typing) => {
      setIsGenerating((prev) => (prev === typing ? prev : typing));
    });
  };

  /* ---- streaming action handler ---- */

  const handleStreamingAction = (
    payload: AssistantActionPayload,
    setMessages: React.Dispatch<React.SetStateAction<ChatKitMessage[]>>,
  ): boolean => {
    if (payload.action === 'stream_start') {
      // First stream event -- record response time
      const responseTiming = stopTimer('response');
      if (responseTiming) {
        console.log(`[AssistantTiming] Stream started \u2014 ${responseTiming}`);
      }
      startTimer('streaming', 'Streaming duration');
      return true;
    }

    if (payload.action === 'stream_chunk') {
      const { streamId, chunk } = payload as Record<string, any>;
      if (typeof streamId !== 'string' || typeof chunk !== 'string') return true;
      const pending = pendingChunksRef.current;
      pending.set(streamId, (pending.get(streamId) ?? '') + chunk);
      flushSetMessagesRef.current = setMessages;
      if (!cancelFlushRef.current) cancelFlushRef.current = scheduleFrame(flushChunks);
      setStreamingMessageId(streamId);
      return true;
    }

    if (payload.action === 'stream_done') {
      const { streamId, fullText } = payload as Record<string, any>;
      if (typeof streamId !== 'string') return true;
      // Land any buffered tokens first so the order chunk -> done holds.
      flushChunks();
      setMessages((prev) => {
        // A stream_done replayed after a reconnect may be all that arrived.
        if (!prev.some((msg) => msg.id === streamId)) {
          return typeof fullText === 'string' && fullText
            ? [
                ...prev,
                {
                  id: streamId,
                  role: 'assistant' as const,
                  content: fullText,
                  isStreaming: false,
                  createdAt: new Date(),
                },
              ]
            : prev;
        }
        return prev.map((msg) =>
          msg.id === streamId
            ? {
                ...msg,
                content: (typeof fullText === 'string' ? fullText : undefined) || msg.content,
                isStreaming: false,
              }
            : msg,
        );
      });
      setStreamingMessageId(null);
      setProgressMessage('');

      // Show timing summary after stream completes
      const streamTiming = stopTimer('streaming');
      const totalTiming = stopTimer('total');
      if (streamTiming || totalTiming) {
        const timingText = [streamTiming, totalTiming].filter(Boolean).join(' \u00b7 ');
        setMessages((prev) => [...prev, toKitMessage('assistant', timingText, { isProgress: true })]);
      }
      return true;
    }

    if (payload.action === 'progress') {
      const progressMsg = typeof payload.message === 'string' ? payload.message : '';
      const step = typeof (payload as any).step === 'number' ? ((payload as any).step as number) : undefined;
      const total = typeof (payload as any).total === 'number' ? ((payload as any).total as number) : undefined;
      const label = step && total ? `[${step}/${total}] ${progressMsg}` : progressMsg;
      setProgressMessage(label);
      return true;
    }

    return false;
  };

  return {
    isGenerating,
    setIsGenerating,
    streamingMessageId,
    setStreamingMessageId,
    progressMessage,
    setProgressMessage,
    progressSteps,
    handleStreamingAction,
    registerTypingHandler,
  };
}

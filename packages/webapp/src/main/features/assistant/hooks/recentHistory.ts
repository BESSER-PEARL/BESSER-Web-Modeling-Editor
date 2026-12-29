import type { Message as ChatKitMessage } from '@/components/chatbot-kit/ui/chat-message';
import type { HistoryTurn } from '../services/AssistantClient';

/**
 * The conversation before `currentMessage`, as the turns the modeling agent can
 * rebuild its memory from (BESSER#745). Status lines (progress, errors, the
 * still-streaming reply) are not conversation, so they are left out. The
 * message being sent is already in the list (it is appended before it is sent),
 * so its last occurrence is dropped: the agent records it itself.
 */
/** A user or assistant message, not a status line (progress, error, a reply still streaming). */
export const isConversationMessage = (m: ChatKitMessage): boolean =>
  (m.role === 'user' || m.role === 'assistant') && !m.isProgress && !m.isError && !m.isStreaming;

export const recentHistoryFrom = (messages: readonly ChatKitMessage[], currentMessage: string): HistoryTurn[] => {
  const turns = messages
    .filter(isConversationMessage)
    .map((m) => ({ role: m.role as HistoryTurn['role'], content: typeof m.content === 'string' ? m.content : '' }));
  for (let i = turns.length - 1; i >= 0; i -= 1) {
    if (turns[i].role === 'user' && turns[i].content.trim() === currentMessage.trim()) {
      turns.splice(i, 1);
      break;
    }
  }
  return turns;
};

/**
 * What the user said since the last generation (its result card), one message a line: the assistant asks before it
 * generates, so the last message is often only a "yes". The last message always counts.
 */
export const requestSinceLastGeneration = (messages: readonly ChatKitMessage[]): string | undefined => {
  const last = messages.map((m) => m.role).lastIndexOf('user');
  if (last < 0) return undefined;
  const start = messages.slice(0, last).map((m) => Boolean(m.specDriven || m.restored)).lastIndexOf(true) + 1;
  return messages.slice(start, last + 1).filter((m) => m.role === 'user').map((m) => m.content).join('\n');
};

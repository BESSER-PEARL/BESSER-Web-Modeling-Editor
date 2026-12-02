import type { Message as ChatKitMessage } from '@/components/chatbot-kit/ui/chat-message';
import { llmKeyRedactor } from '../../../shared/services/llmKeyStorage';
import { readLlmUsage } from '../../../shared/traceability/traceStore';
import type { AssistantTurnUsage, ProjectConversation, ProjectConversationTurn } from '../../../shared/types/project';
import { sumTurnUsages } from '../../../shared/utils/assistantUsage';
import { isConversationMessage } from './recentHistory';

/**
 * The assistant conversation kept on the project (BESSER#745): saved with it
 * in the browser and written to its GitHub repo, so the user's specification
 * outlives the chat session. Bounded so the project file stays small.
 */
export const MAX_PROJECT_CONVERSATION_TURNS = 50;
export const MAX_PROJECT_CONVERSATION_CHARS = 4000;

/** The key a restored exchange's usage is kept under on its message. */
const RESTORED_USAGE_KEY = 'project';

/** Newest turns kept, long ones cut: applied on write and again on read. */
const boundTurns = (turns: readonly ProjectConversationTurn[]): ProjectConversationTurn[] =>
  turns
    .slice(-MAX_PROJECT_CONVERSATION_TURNS)
    .map((t) => ({ ...t, content: t.content.slice(0, MAX_PROJECT_CONVERSATION_CHARS) }));

const isoTime = (value: unknown): string | undefined => {
  const time = value instanceof Date ? value : typeof value === 'string' ? new Date(value) : undefined;
  return time && !isNaN(time.getTime()) ? time.toISOString() : undefined;
};

/**
 * The conversation's turns as stored on the project: newest kept, long ones cut.
 * The project goes to localStorage and the user's repository, where an API key
 * must never go, so the stored key is removed if the user pasted it into the chat.
 * The last reply of an exchange carries the model and the usage the agent reported for it.
 */
export const projectConversationTurns = (messages: readonly ChatKitMessage[]): ProjectConversationTurn[] => {
  const redact = llmKeyRedactor();
  const turns: ProjectConversationTurn[] = [];
  let usages: Record<string, AssistantTurnUsage> = {};
  let lastReply = -1;
  const closeExchange = () => {
    const usage = sumTurnUsages(Object.values(usages));
    if (usage && lastReply >= 0) turns[lastReply] = { ...turns[lastReply], model: usage.model, llmUsage: usage };
  };
  for (const m of messages.filter(isConversationMessage)) {
    if (m.role === 'user') {
      closeExchange();
      usages = {};
      lastReply = -1;
    }
    usages = { ...usages, ...m.turnUsage };
    const content = redact(typeof m.content === 'string' ? m.content : '');
    if (!content.trim()) continue;
    const at = isoTime(m.createdAt);
    turns.push({ role: m.role as ProjectConversationTurn['role'], content, ...(at ? { at } : {}) });
    if (m.role === 'assistant') lastReply = turns.length - 1;
  }
  closeExchange();
  return boundTurns(turns);
};

/**
 * Record a usage report of agent turn `turnId` on the exchange it belongs to: the user message that holds the
 * turn's earlier report, else the last user message. Each agent turn's latest report replaces its earlier ones;
 * `previous` is the report it replaced. `earlier` is the turn's last report seen in this session: when no message
 * holds it any more (a new chat), the report is filed nowhere and `earlier` is returned as `previous`.
 */
export const withExchangeUsage = (
  messages: readonly ChatKitMessage[],
  turnId: string | undefined,
  usage: AssistantTurnUsage,
  earlier?: AssistantTurnUsage,
): { messages: ChatKitMessage[]; previous: AssistantTurnUsage | undefined } => {
  const key = turnId ?? 'turn';
  const holder =
    turnId === undefined ? -1 : messages.findIndex((m) => m.role === 'user' && m.turnUsage?.[key] !== undefined);
  const index = holder >= 0 || earlier ? holder : messages.map((m) => m.role).lastIndexOf('user');
  if (index < 0) return { messages: [...messages], previous: earlier };
  const exchange = messages[index];
  const next = [...messages];
  next[index] = { ...exchange, turnUsage: { ...exchange.turnUsage, [key]: usage } };
  return { messages: next, previous: exchange.turnUsage?.[key] ?? earlier };
};

export const sameTurns = (
  a: readonly ProjectConversationTurn[],
  b: readonly ProjectConversationTurn[] | undefined,
): boolean => {
  const other = Array.isArray(b) ? b : [];
  return a.length === other.length && a.every((t, i) => t.role === other[i]?.role && t.content === other[i]?.content);
};

/** Whether the project already stores exactly these turns, their time and usage included. */
export const sameStoredTurns = (
  a: readonly ProjectConversationTurn[],
  b: readonly ProjectConversationTurn[] | undefined,
): boolean => JSON.stringify(a) === JSON.stringify(Array.isArray(b) ? b : []);

/** The project field for these turns: none for an empty conversation. */
export const toProjectConversation = (turns: ProjectConversationTurn[]): ProjectConversation | undefined =>
  turns.length > 0 ? { turns, updatedAt: new Date().toISOString() } : undefined;

const isTurn = (value: unknown): value is ProjectConversationTurn =>
  typeof value === 'object' &&
  value !== null &&
  ((value as ProjectConversationTurn).role === 'user' || (value as ProjectConversationTurn).role === 'assistant') &&
  typeof (value as ProjectConversationTurn).content === 'string';

/**
 * Chat messages for a conversation read back from a project. The project may
 * come from an imported file or someone else's repository, so the field is
 * checked: anything that is not a list of turns restores nothing, and a time or
 * usage that does not parse is dropped.
 */
export const messagesFromProjectConversation = (
  conversation: ProjectConversation | undefined,
  makeMessage: (role: ProjectConversationTurn['role'], content: string) => ChatKitMessage,
): ChatKitMessage[] => {
  const turns: unknown = (conversation as { turns?: unknown } | undefined)?.turns;
  if (!Array.isArray(turns)) return [];
  return boundTurns(turns.filter(isTurn)).map((t) => {
    const at = isoTime(t.at);
    const usage = t.role === 'assistant' ? readLlmUsage(t.llmUsage) : undefined;
    return {
      ...makeMessage(t.role, t.content),
      createdAt: at ? new Date(at) : undefined,
      ...(usage ? { turnUsage: { [RESTORED_USAGE_KEY]: usage } } : {}),
    };
  });
};

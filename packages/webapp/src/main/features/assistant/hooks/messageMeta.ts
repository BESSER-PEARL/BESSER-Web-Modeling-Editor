/** What a surface shows with one assistant message besides its text (badge, quick actions, recovery). */
import type { EngineAction, EngineName } from '../services/engineErrorAction';
import type { SuggestedAction } from './useAssistantLogic';

export interface MessageMeta {
  /** Suggested follow-up actions shown as quick-action chips after this message. */
  suggestedActions?: SuggestedAction[];
  /** Badge type indicating the nature of the message (injection, error, generation). */
  badge?: 'injection' | 'error' | 'generation';
  /** Human-readable badge label, e.g. "Applied to ClassDiagram". */
  badgeLabel?: string;
  /**
   * True when the agent reported a rate-limit / auth error and the user can
   * recover by supplying their own API key. Surfaces render an inline
   * "Add your API key" button that opens the AssistantByokDialog.
   */
  needsApiKey?: boolean;
  /**
   * The desktop app's AI CLI engine needs the user (not installed, not signed in, at its usage
   * limit): the surface offers the engine's Settings instead of "Add your API key".
   */
  engineAction?: EngineAction;
  engine?: EngineName;
}

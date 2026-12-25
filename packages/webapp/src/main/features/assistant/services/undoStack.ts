/**
 * What the assistant changed, so that the change can be taken back: by "undo that" in the chat and by the button under
 * a change of the pages. The list is shared by both chat surfaces and lasts as long as the page.
 */

import { sameGuiPart } from '../../../shared/utils/guiAssistantEdit';

export interface AssistantEdit {
  projectId?: string;
  diagramType: string;
  diagramId: string;
  /** The diagram's title, for a diagram that is gone by the time of the undo. */
  title?: string;
  /** The turn of the user's message it answers: the edits of one message are undone together. */
  turnId?: string;
  /** The chat message that reported it, and what that message said. */
  messageId?: string;
  said?: string;
  /** The diagram before the edit; null when the edit created the diagram. */
  model: unknown;
  /** The diagram after the edit. */
  base: unknown;
}

/** The last edits, the newest at the end; replaced on every change, so that it is a snapshot for React. */
let edits: readonly AssistantEdit[] = [];
const MAX_EDITS = 10;
const listeners = new Set<() => void>();
/** Code was generated after the newest edit: "the last change" may mean the code. */
let isCodeNewer = false;

function setEdits(next: readonly AssistantEdit[]): void {
  edits = next;
  listeners.forEach((listener) => listener());
}

export function onEdits(listener: () => void): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

/** A reply that changed nothing is no edit. */
export function rememberEdit(edit: AssistantEdit): void {
  if (sameGuiPart(edit.model, edit.base)) return;
  isCodeNewer = false;
  setEdits([...edits, edit].slice(-MAX_EDITS));
}

export const forgetEdit = (edit: AssistantEdit): void => setEdits(edits.filter((other) => other !== edit));

export const clearUndoStack = (): void => {
  isCodeNewer = false;
  setEdits([]);
};

export const noteGeneration = (): void => void (isCodeNewer = true);
export const isCodeNewerThanEdits = (): boolean => isCodeNewer;

/** The newest edit of a project, or of one of its diagrams, that is not undone. */
export const lastEdit = (projectId?: string, diagramId?: string): AssistantEdit | undefined =>
  edits.filter((edit) => edit.projectId === projectId && (!diagramId || edit.diagramId === diagramId)).pop();

/**
 * The edits made for the same message as `lastEdit`, the newest first. They are undone together, but one after the
 * other: the user may have changed something between them.
 */
export function lastRequestEdits(projectId?: string, diagramId?: string): AssistantEdit[] {
  const last = lastEdit(projectId, diagramId);
  return edits
    .filter((edit) => edit === last || (last?.turnId && edit.turnId === last.turnId && edit.projectId === projectId
      && (!diagramId || edit.diagramId === diagramId)))
    .reverse();
}

/** The editor asked for a repair of the newest edit: what turn `turnId` changes is undone together with that edit. */
export function joinLastRequest(projectId: string | undefined, turnId: string): void {
  const last = lastEdit(projectId);
  if (!last) return;
  setEdits(edits.map((edit) => (edit === last || (last.turnId && edit.turnId === last.turnId) ? { ...edit, turnId } : edit)));
}

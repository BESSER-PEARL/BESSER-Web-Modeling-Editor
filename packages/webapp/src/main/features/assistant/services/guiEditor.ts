/**
 * The assistant's side of an edit of the GUI: what was sent, handing the answer to the open GUI editor, and undoing it.
 * The merge with what the user did meanwhile is the editor's (`shared/utils/guiAssistantEdit.ts`).
 */
import type { GrapesJSProjectData } from '../../../shared/types/project';
import type { GuiLoadRequest, GuiLoadResult } from '../../../shared/utils/guiAssistantEdit';

interface SentGui {
  diagramId: string;
  model: GrapesJSProjectData;
}

/** The GUI each of the last requests carried, by turn id. */
const sentGuis = new Map<string, SentGui>();
const MAX_SENT = 5;

export function rememberSentGui(turnId: string | null, sent: SentGui): void {
  const key = turnId ?? '';
  sentGuis.delete(key);
  sentGuis.set(key, sent);
  if (sentGuis.size > MAX_SENT) sentGuis.delete(sentGuis.keys().next().value!);
}

/** What the turn sent; for a turn nobody knows, the newest of a diagram of the open project (`isOpen`). */
export const sentGuiOf = (turnId: string | undefined, isOpen: (diagramId: string) => boolean): SentGui | undefined =>
  sentGuis.get(turnId ?? '') ?? [...sentGuis.values()].filter((sent) => isOpen(sent.diagramId)).pop();

/** An edit of a GUI by the assistant: `model` before it and `base` after it. */
export interface GuiUndo {
  diagramId: string;
  turnId?: string;
  /** The message that reported it. */
  messageId?: string;
  model: GrapesJSProjectData;
  base: GrapesJSProjectData;
}

/** The last edits, the newest at the end; replaced on every change, so that it is a snapshot for React. */
let edits: readonly GuiUndo[] = [];
const MAX_EDITS = 10;
const editListeners = new Set<() => void>();

function setEdits(next: readonly GuiUndo[]): void {
  edits = next;
  editListeners.forEach((listener) => listener());
}

export function onGuiEdits(listener: () => void): () => void {
  editListeners.add(listener);
  return () => void editListeners.delete(listener);
}

/** The newest edit of a GUI that is not undone. */
export const lastGuiEdit = (diagramId?: string): GuiUndo | undefined =>
  edits.filter((edit) => edit.diagramId === diagramId).pop();

/**
 * All edits of the turn of `lastGuiEdit`, the newest first. They are undone together, but one after the other: the user
 * may have changed something between them.
 */
export function lastGuiTurn(diagramId?: string): GuiUndo[] {
  const last = lastGuiEdit(diagramId);
  return edits.filter((edit) => edit === last || (last?.turnId && edit.diagramId === diagramId && edit.turnId === last.turnId)).reverse();
}

export const rememberGuiEdit = (edit: GuiUndo): void => setEdits([...edits, edit].slice(-MAX_EDITS));

export const forgetGuiEdit = (edit: GuiUndo): void => setEdits(edits.filter((other) => other !== edit));

export function waitForGuiEditor(ms = 8000): Promise<boolean> {
  const isReady = () => (window as any).__WME_GUI_EDITOR_READY__ === true;
  if (isReady()) return Promise.resolve(true);
  return new Promise((resolve) => {
    const settle = () => {
      clearTimeout(timeout);
      window.removeEventListener('wme:gui-editor-ready', settle);
      resolve(isReady());
    };
    const timeout = setTimeout(settle, ms);
    window.addEventListener('wme:gui-editor-ready', settle);
  });
}

/** Hand a GUI to the open editor. The user may be asked something first, which takes as long as it takes. */
export function loadIntoGuiEditor(request: GuiLoadRequest): Promise<GuiLoadResult> {
  return new Promise((resolve) => {
    const settle = (result: GuiLoadResult) => {
      clearTimeout(timeout);
      window.removeEventListener('wme:assistant-load-gui-model-done', onDone);
      resolve(result);
    };
    const onDone = (event: Event) => settle((event as CustomEvent).detail ?? { ok: false, error: 'No response' });
    const timeout = setTimeout(() => settle({ ok: false, error: 'Timed out waiting for GUI editor' }), 10_000);
    window.addEventListener('wme:assistant-load-gui-model-done', onDone);
    window.dispatchEvent(
      new CustomEvent('wme:assistant-load-gui-model', { detail: { ...request, onAsk: () => clearTimeout(timeout) } }),
    );
  });
}

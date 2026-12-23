/**
 * The assistant's side of an edit of the GUI: what was sent, handing the answer to the open GUI editor, and undoing it.
 * The merge with what the user did meanwhile is the editor's (`shared/utils/guiAssistantEdit.ts`).
 */
import type { GrapesJSProjectData } from '../../../shared/types/project';

interface SentGui {
  diagramId: string;
  model: GrapesJSProjectData;
}

/** The GUI each of the last requests carried, by turn id; the newest also answers for a turn nobody knows. */
const sentGuis = new Map<string, SentGui>();
const MAX_SENT = 5;

export function rememberSentGui(turnId: string | null, sent: SentGui): void {
  const key = turnId ?? '';
  sentGuis.delete(key);
  sentGuis.set(key, sent);
  if (sentGuis.size > MAX_SENT) sentGuis.delete(sentGuis.keys().next().value!);
}

export const sentGuiOf = (turnId?: string): SentGui | undefined =>
  sentGuis.get(turnId ?? '') ?? [...sentGuis.values()].pop();

/** The last edit of a GUI by the assistant: `model` before it and `base` after it. One turn is one edit. */
interface GuiUndo {
  diagramId: string;
  turnId?: string;
  model: GrapesJSProjectData;
  base: GrapesJSProjectData;
}

let lastEdit: GuiUndo | null = null;

export function rememberGuiEdit(edit: GuiUndo): void {
  const sameTurn = lastEdit && edit.turnId && lastEdit.turnId === edit.turnId && lastEdit.diagramId === edit.diagramId;
  lastEdit = sameTurn ? { ...edit, model: lastEdit!.model } : edit;
}

/** The edit to undo, once. */
export function takeGuiEdit(): GuiUndo | null {
  const edit = lastEdit;
  lastEdit = null;
  return edit;
}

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

export interface GuiLoadRequest {
  model: unknown;
  base?: GrapesJSProjectData;
  changedPages?: string[];
  source?: 'user';
}

export interface GuiLoadResult {
  ok: boolean;
  error?: string;
  /** The pages that keep the user's version, by the user's choice. */
  keptPages?: string[];
  undo?: { model: GrapesJSProjectData; base: GrapesJSProjectData };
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

/**
 * The assistant's side of an edit of the GUI: what was sent, and handing the answer to the open GUI editor.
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

/**
 * elementFocusSignal — show one diagram element on the canvas: centre it, select
 * it and mark it (the mark is drawn by `ModelFocusLayer`).
 *
 * Switching diagram type recreates the BesserEditor, so a caller that switches
 * first has no editor to focus yet. It raises a one-shot request instead, and
 * `BesserEditorComponent` consumes it after loading the model.
 */
import type { BesserEditor } from '@besser/wme';

let pending: string | null = null;
const listeners = new Set<(elementId: string) => void>();

/** Centre the editor on the element, then mark it once the pan has ended. */
export function focusElementOnCanvas(editor: BesserEditor, elementId: string): void {
  void Promise.resolve(editor.scrollToElement(elementId)).finally(() => {
    listeners.forEach((listener) => listener(elementId));
  });
}

/** Called with the id of every element focused from now on. */
export function subscribeToElementFocus(listener: (elementId: string) => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Ask the next editor setup to focus this element. */
export function requestElementFocusOnNextSetup(elementId: string): void {
  pending = elementId;
}

/** Drop a request that will not be consumed (the diagram switch failed). */
export function clearElementFocusRequest(): void {
  pending = null;
}

/** Return the requested element id, clearing the request (one-shot). */
export function consumeElementFocusRequest(): string | null {
  const id = pending;
  pending = null;
  return id;
}

/** The ids among `ids` that are on the editor's canvas: a node, an edge or a node's row (attribute, method, …). */
export function elementIdsOnCanvas(editor: BesserEditor, ids: readonly string[]): string[] {
  const nodes = editor.getNodes();
  const known = new Set<string>([...nodes.map((node) => node.id), ...editor.getEdges().map((edge) => edge.id)]);
  for (const node of nodes) {
    for (const value of Object.values((node.data ?? {}) as Record<string, unknown>)) {
      if (!Array.isArray(value)) continue;
      for (const row of value) {
        const id = (row as { id?: unknown } | null)?.id;
        if (typeof id === 'string') known.add(id);
      }
    }
  }
  return ids.filter((id) => known.has(id));
}

/** Select the elements, then centre the canvas on the first and mark it; false when none is on the canvas. */
export function focusElementsOnCanvas(editor: BesserEditor, ids: readonly string[]): boolean {
  const onCanvas = elementIdsOnCanvas(editor, ids);
  if (onCanvas.length === 0) return false;
  editor.select(onCanvas);
  focusElementOnCanvas(editor, onCanvas[0]);
  return true;
}

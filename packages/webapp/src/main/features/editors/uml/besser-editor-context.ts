import { BesserEditor } from '@besser/wme';
import { createContext } from 'react';

export type BesserEditorContextType = {
  editor?: BesserEditor;
  setEditor: (editor: BesserEditor | undefined) => void;
};

// Provide a default no-op function for `setEditor`
export const BesserEditorContext = createContext<BesserEditorContextType>({
  setEditor: () => {
    throw new Error("setEditor is not defined. Make sure to wrap your component within BesserEditorProvider.");
  },
});

export const { Consumer: BesserEditorConsumer, Provider: BesserEditorProvider } = BesserEditorContext;

const shownDiagramIds = new WeakMap<object, string>();

/** Records the diagram an editor instance was loaded with. */
export const markDiagramShown = (editor: BesserEditor, diagramId: string): void => {
  shownDiagramIds.set(editor, diagramId);
};

/** Id of the diagram `editor` was loaded with, if the editor component loaded it. */
export const diagramShownBy = (editor: unknown): string | undefined =>
  editor && typeof editor === 'object' ? shownDiagramIds.get(editor) : undefined;

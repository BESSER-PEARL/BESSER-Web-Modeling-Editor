/**
 * BESSER #640: every diagram switch builds a new editor, so the zoom and
 * scroll position were lost on each tab switch or trip to another editor.
 * The view is kept per diagram for the session and restored on the rebuild.
 */

import React from 'react';
import { configureStore } from '@reduxjs/toolkit';
import { Provider } from 'react-redux';
import { act, cleanup, render, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { UMLDiagramType, type CanvasView } from '@besser/wme';

import {
  createProjectThunk,
  switchDiagramIndexThunk,
  workspaceReducer,
} from '../../../../app/store/workspaceSlice';
import { createDefaultProject, createEmptyDiagram } from '../../../../shared/types/project';
import { BesserEditorProvider } from '../besser-editor-context';
import { BesserEditorComponent } from '../BesserEditorComponent';

vi.mock('../../../inter-diagram', () => ({
  useAgentDiagramLinker: () => null,
  useElementPickerProvider: () => null,
}));
vi.mock('../../../traceability', () => ({ useTraceabilityProvider: () => null }));

type FakeEditor = { canvasView?: CanvasView; restored: CanvasView[] };

vi.mock('@besser/wme', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@besser/wme')>();
  class FakeEditor {
    nextRender = Promise.resolve();
    ready = Promise.resolve();
    model: unknown = undefined;
    canvasView?: CanvasView = { x: 0, y: 0, zoom: 1 };
    restored: CanvasView[] = [];
    subscribeToModelChange() {
      return 1;
    }
    subscribeToBesserErrors() {
      return 2;
    }
    unsubscribeFromModelChange() {}
    setAgentDiagramLinker() {}
    setLineageProvider() {}
    setElementPickerProvider() {}
    setTraceabilityProvider() {}
    restoreView(view: CanvasView) {
      this.restored.push(view);
      this.canvasView = view;
    }
    destroy() {}
  }
  return { ...actual, BesserEditor: FakeEditor };
});

afterEach(() => cleanup());

function setup() {
  const project = createDefaultProject('P', '', 'me');
  project.currentDiagramType = 'ClassDiagram';
  const diagramA = project.diagrams.ClassDiagram[0];
  const diagramB = createEmptyDiagram('B', UMLDiagramType.ClassDiagram);
  project.diagrams.ClassDiagram.push(diagramB);

  const store = configureStore({
    reducer: { workspace: workspaceReducer },
    middleware: (getDefault) => getDefault({ serializableCheck: false, immutableCheck: false }),
  });
  store.dispatch(createProjectThunk.fulfilled(project, 'test', {} as any));

  const editors: FakeEditor[] = [];
  const setEditor = (editor: unknown) => {
    if (editor) editors.push(editor as FakeEditor);
  };
  const tree = () => (
    <BesserEditorProvider value={{ setEditor: setEditor as any }}>
      <Provider store={store}>
        <BesserEditorComponent />
      </Provider>
    </BesserEditorProvider>
  );
  const show = async (diagram: typeof diagramA, index: number) => {
    const before = editors.length;
    await act(async () => {
      store.dispatch(
        switchDiagramIndexThunk.fulfilled({ diagram, diagramType: 'ClassDiagram', index } as any, 'test', {
          diagramType: 'ClassDiagram',
          index,
        }),
      );
    });
    await waitFor(() => expect(editors.length).toBe(before + 1));
  };
  return { diagramA, diagramB, editors, tree, show };
}

const zoomedIn: CanvasView = { x: -200, y: -300, zoom: 2 };

describe('canvas view across editor rebuilds (#640)', () => {
  it('restores zoom and pan when switching back to a diagram tab', async () => {
    const { diagramA, diagramB, editors, tree, show } = setup();
    render(tree());
    await waitFor(() => expect(editors.length).toBe(1));
    editors[0].canvasView = zoomedIn;

    await show(diagramB, 1);
    // Another diagram does not inherit the view.
    expect(editors[1].restored).toEqual([]);

    await show(diagramA, 0);
    expect(editors[2].restored).toEqual([zoomedIn]);
  });

  it('restores zoom and pan after the canvas was unmounted for another editor', async () => {
    const { editors, tree } = setup();
    const first = render(tree());
    await waitFor(() => expect(editors.length).toBe(1));
    editors[0].canvasView = { x: 40, y: 10, zoom: 1.5 };

    // Going to the GUI, quantum or KG editor unmounts the UML canvas.
    first.unmount();
    render(tree());
    await waitFor(() => expect(editors.length).toBe(2));
    expect(editors[1].restored).toEqual([{ x: 40, y: 10, zoom: 1.5 }]);
  });
});

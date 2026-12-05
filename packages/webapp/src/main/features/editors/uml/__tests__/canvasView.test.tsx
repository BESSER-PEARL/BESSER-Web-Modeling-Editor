/**
 * BESSER #640: every diagram switch builds a new Apollon editor, so the zoom
 * and scroll position were lost on each tab switch or trip to another editor.
 * The view is kept per diagram for the session and restored on the rebuild.
 */

import React from 'react';
import { configureStore } from '@reduxjs/toolkit';
import { Provider } from 'react-redux';
import { act, cleanup, render, waitFor } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { UMLDiagramType, type ApollonEditor } from '@besser/wme';

import { EditorRepository } from '../../../../../../../editor/src/main/services/editor/editor-repository';
import {
  createProjectThunk,
  switchDiagramIndexThunk,
  workspaceReducer,
} from '../../../../app/store/workspaceSlice';
import { createDefaultProject, createEmptyDiagram } from '../../../../shared/types/project';
import { ApollonEditorContext } from '../apollon-editor-context';
import { ApollonEditorComponent } from '../ApollonEditorComponent';

vi.mock('../../../inter-diagram', () => ({
  useAgentDiagramLinker: () => null,
  useElementPickerProvider: () => null,
}));
vi.mock('../../../traceability', () => ({ useTraceabilityProvider: () => null }));

beforeAll(() => {
  if (!(SVGElement.prototype as any).getBBox) {
    (SVGElement.prototype as any).getBBox = () => ({ x: 0, y: 0, width: 50, height: 16 });
  }
});

afterEach(() => cleanup());

const zoomOf = (editor: ApollonEditor) => (editor as any).store.getState().editor.zoomFactor as number;
const scroller = (container: HTMLElement) => container.querySelector('[data-editor-scroll]') as HTMLElement;
const nextFrame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));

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

  const editors: ApollonEditor[] = [];
  const setEditor = (editor: ApollonEditor | undefined) => {
    if (editor) editors.push(editor);
  };
  const tree = () => (
    <ApollonEditorContext.Provider value={{ setEditor }}>
      <Provider store={store}>
        <ApollonEditorComponent />
      </Provider>
    </ApollonEditorContext.Provider>
  );
  const show = async (diagram: typeof diagramA, index: number) => {
    const before = editors.length;
    await act(async () => {
      store.dispatch(switchDiagramIndexThunk.fulfilled({ diagram, diagramType: 'ClassDiagram', index } as any, 'test', {
        diagramType: 'ClassDiagram',
        index,
      }));
    });
    await waitFor(() => expect(editors.length).toBe(before + 1));
  };
  return { store, diagramA, diagramB, editors, tree, show };
}

async function zoomAndScroll(editor: ApollonEditor, container: HTMLElement) {
  await act(async () => {
    // The component hands the editor over before the rebuild its model load started has mounted;
    // a zoom sent to the store being replaced is lost, so wait for the new one.
    await editor.nextRender;
    (editor as any).store.dispatch(EditorRepository.setZoomFactor(2));
  });
  scroller(container).scrollTop = 300;
  scroller(container).scrollLeft = 200;
}

describe('Apollon canvas view across editor rebuilds (#640)', () => {
  it('restores zoom and scroll when switching back to a diagram tab', async () => {
    const { diagramA, diagramB, editors, tree, show } = setup();
    const { container } = render(tree());
    await waitFor(() => expect(editors.length).toBe(1));
    await zoomAndScroll(editors[0], container);

    await show(diagramB, 1);
    // Another diagram does not inherit the view.
    expect(zoomOf(editors[1])).toBe(1);

    await show(diagramA, 0);
    await act(nextFrame);
    expect(zoomOf(editors[2])).toBe(2);
    expect(scroller(container).scrollTop).toBe(300);
    expect(scroller(container).scrollLeft).toBe(200);
  });

  it('restores zoom and scroll after the canvas was unmounted for another editor', async () => {
    const { editors, tree } = setup();
    const first = render(tree());
    await waitFor(() => expect(editors.length).toBe(1));
    await zoomAndScroll(editors[0], first.container);

    // Going to the GUI, quantum or KG editor unmounts the Apollon canvas.
    first.unmount();
    const second = render(tree());
    await waitFor(() => expect(editors.length).toBe(2));
    await act(nextFrame);
    expect(zoomOf(editors[1])).toBe(2);
    expect(scroller(second.container).scrollTop).toBe(300);
    expect(scroller(second.container).scrollLeft).toBe(200);
  });
});

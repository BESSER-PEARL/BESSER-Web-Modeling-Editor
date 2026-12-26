/**
 * A class diagram without `assessments` threw while the editor loaded it, before the editor started to save:
 * "Editor setup failed", and every later edit was lost. A run's model was stored like that. Uses the real editor.
 */
import React from 'react';
import { configureStore } from '@reduxjs/toolkit';
import { Provider } from 'react-redux';
import { act, cleanup, render, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { BesserEditor, UMLModel } from '@besser/wme';

import { loadProjectThunk, workspaceReducer } from '../../../../app/store/workspaceSlice';
import { storeRepoModelAsProject } from '../../../../shared/services/project-import/projectImport';
import { withRunClassDiagram } from '../../../../shared/services/project-import/runClassDiagram';
import { ProjectStorageRepository } from '../../../../shared/services/storage/ProjectStorageRepository';
import { createDefaultProject, type BesserProject } from '../../../../shared/types/project';
import { BesserEditorProvider } from '../besser-editor-context';
import { BesserEditorComponent } from '../BesserEditorComponent';

vi.mock('../../../inter-diagram', () => ({
  useAgentDiagramLinker: () => null,
  useElementPickerProvider: () => null,
}));
vi.mock('../../../traceability', () => ({ useTraceabilityProvider: () => null }));

const reportError = vi.hoisted(() => vi.fn());
vi.mock('../../../../shared/services/errors/reportError', () => ({
  reportError,
  notifyError: (context: string) => (error: unknown) => reportError(`${context} failed: ${String(error)}`),
}));

// React Flow needs it; jsdom has none.
vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });

const classNode = (name: string) => ({
  id: name, type: 'class', position: { x: 0, y: 0 }, width: 160, height: 100, data: { name, attributes: [], methods: [] },
});
const ASSESSMENTS = { Order: { modelElementId: 'Order', elementType: 'class', score: 2 } };

/** A stored project whose class diagram holds the class `Order`; `over` changes the model. */
function shop(over: Record<string, unknown> = {}): BesserProject {
  const project = createDefaultProject('Shop', '', 'me');
  project.currentDiagramType = 'ClassDiagram';
  const diagram = project.diagrams.ClassDiagram[0];
  diagram.model = { ...(diagram.model as object), nodes: [classNode('Order')], ...over } as never;
  ProjectStorageRepository.saveProject(project);
  return project;
}

const storedModel = (project: BesserProject) =>
  ProjectStorageRepository.loadProject(project.id)!.diagrams.ClassDiagram[0].model as unknown as UMLModel;

/** Open the stored project in the editor, rename `Order` to `Purchase` and return the model stored after that. */
async function renameAndRead(project: BesserProject): Promise<UMLModel> {
  const store = configureStore({
    reducer: { workspace: workspaceReducer },
    middleware: (getDefault) => getDefault({ serializableCheck: false, immutableCheck: false }),
  });
  await store.dispatch(loadProjectThunk(project.id));
  const editors: BesserEditor[] = [];
  render(
    <BesserEditorProvider value={{ setEditor: ((editor?: BesserEditor) => editor && editors.push(editor)) as never }}>
      <Provider store={store}>
        <BesserEditorComponent />
      </Provider>
    </BesserEditorProvider>,
  );
  await waitFor(() => expect(reportError.mock.calls.length + editors.length).toBeGreaterThan(0));
  expect(reportError).not.toHaveBeenCalled();
  act(() => {
    const { model } = editors[0];
    editors[0].applyModel({
      ...model,
      nodes: model.nodes.map((node) => (node.id === 'Order' ? { ...node, data: { ...node.data, name: 'Purchase' } } : node)),
    });
  });
  await waitFor(() => expect(storedModel(project).nodes.map((node) => node.data.name)).toContain('Purchase'));
  return storedModel(project);
}

beforeEach(() => {
  localStorage.clear();
  reportError.mockClear();
});
afterEach(() => cleanup());

describe('a class diagram without assessments', () => {
  it.each([['no', undefined], ['null', null]])('opens and saves an edit with %s assessments stored', async (_name, assessments) => {
    const stored = await renameAndRead(shop({ assessments }));

    expect(stored.assessments).toEqual({});
  });

  it("saves an edit made after a run's model was taken, and keeps the assessments", async () => {
    const project = shop({ assessments: ASSESSMENTS });
    // As the server returns it: a class more, and no assessments.
    const run = structuredClone(project);
    Object.assign(run.diagrams.ClassDiagram[0].model as object, { nodes: [classNode('Order'), classNode('Invoice')], assessments: {} });
    storeRepoModelAsProject(withRunClassDiagram(project, run as never), project.id);

    const stored = await renameAndRead(project);

    expect(stored.nodes.map((node) => node.data.name)).toEqual(['Purchase', 'Invoice']);
    expect(stored.assessments).toEqual(ASSESSMENTS);
  });
});

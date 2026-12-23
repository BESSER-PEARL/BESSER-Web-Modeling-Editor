/**
 * An edit is saved 300 ms after it is made. Leaving the diagram within that time dropped it, because the save was
 * matched against the diagram active at that moment, which was already the next one.
 */

import React from 'react';
import { configureStore } from '@reduxjs/toolkit';
import { Provider } from 'react-redux';
import { act, cleanup, render, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { UMLDiagramType } from '@besser/wme';

import {
  addDiagramThunk,
  loadProjectThunk,
  removeDiagramThunk,
  switchDiagramIndexThunk,
  syncProjectFromStorage,
  workspaceReducer,
} from '../../../../app/store/workspaceSlice';
import { createDefaultProject, createEmptyDiagram, type BesserProject } from '../../../../shared/types/project';
import { ProjectStorageRepository } from '../../../../shared/services/storage/ProjectStorageRepository';
import { BesserEditorProvider } from '../besser-editor-context';
import { BesserEditorComponent } from '../BesserEditorComponent';

vi.mock('../../../inter-diagram', () => ({
  useAgentDiagramLinker: () => null,
  useElementPickerProvider: () => null,
}));
vi.mock('../../../traceability', () => ({ useTraceabilityProvider: () => null }));

type FakeEditor = { model: any; edit: (model: unknown) => void };

vi.mock('@besser/wme', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@besser/wme')>();
  class FakeEditor {
    nextRender = Promise.resolve();
    model: unknown = undefined;
    private onChange?: (model: unknown) => void;
    edit(model: unknown) {
      this.model = model;
      this.onChange?.(model);
    }
    subscribeToModelChange(callback: (model: unknown) => void) {
      this.onChange = callback;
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
    destroy() {}
  }
  return { ...actual, BesserEditor: FakeEditor };
});

const withClass = (model: any, name: string) => ({
  ...model,
  nodes: [
    { id: name, type: 'class', position: { x: 0, y: 0 }, width: 160, height: 100, data: { name, attributes: [], methods: [] } },
  ],
});

/** The class names of each stored class diagram, in tab order. */
const stored = (project: BesserProject) =>
  ProjectStorageRepository.loadProject(project.id)!.diagrams.ClassDiagram.map((d) =>
    (d.model as any).nodes.map((n: any) => n.data.name).join(),
  );

async function openProject() {
  const project = createDefaultProject('Shop', '', 'me');
  project.currentDiagramType = 'ClassDiagram';
  const [first] = project.diagrams.ClassDiagram;
  const second = createEmptyDiagram('B', UMLDiagramType.ClassDiagram);
  first.model = withClass(first.model, 'Alpha');
  second.model = withClass(second.model, 'Beta');
  project.diagrams.ClassDiagram.push(second);
  ProjectStorageRepository.saveProject(project);

  const store = configureStore({
    reducer: { workspace: workspaceReducer },
    middleware: (getDefault) => getDefault({ serializableCheck: false, immutableCheck: false }),
  });
  await store.dispatch(loadProjectThunk(project.id));

  const editors: FakeEditor[] = [];
  render(
    <BesserEditorProvider
      value={{ setEditor: ((editor?: FakeEditor) => editor && editors.push(editor)) as any }}
    >
      <Provider store={store}>
        <BesserEditorComponent />
      </Provider>
    </BesserEditorProvider>,
  );
  await waitFor(() => expect(editors).toHaveLength(1));

  /** Edits the open diagram, then acts at once: within the 300 ms before the edit is saved. */
  const editThen = async (action: () => unknown) => {
    await act(async () => {
      editors[0].edit(withClass(editors[0].model, 'Edited'));
      await action();
    });
    await waitFor(() => expect(editors).toHaveLength(2));
  };
  return { project, store, editors, editThen };
}

beforeEach(() => localStorage.clear());
afterEach(() => cleanup());

describe('an edit made just before leaving the diagram', () => {
  it('is saved in its own diagram when the user clicks another tab', async () => {
    const { project, store, editors, editThen } = await openProject();

    await editThen(() => store.dispatch(switchDiagramIndexThunk({ diagramType: 'ClassDiagram', index: 1 })));

    expect(stored(project)).toEqual(['Edited', 'Beta']);
    // The tab that was opened stays the active one and shows its own model.
    const { workspace } = store.getState();
    expect(workspace.activeDiagram?.id).toBe(project.diagrams.ClassDiagram[1].id);
    expect(workspace.activeDiagramIndex).toBe(1);
    expect((workspace.project!.diagrams.ClassDiagram[0].model as any).nodes[0].data.name).toBe('Edited');
    expect(editors[1].model.nodes[0].data.name).toBe('Beta');
  });

  it('is saved when the user adds a diagram', async () => {
    const { project, store, editThen } = await openProject();

    await editThen(() => store.dispatch(addDiagramThunk({ diagramType: 'ClassDiagram' })));

    expect(stored(project)).toEqual(['Edited', 'Beta', '']);
  });

  it('does not land in the next diagram when its own is deleted', async () => {
    const { project, store, editThen } = await openProject();

    await editThen(() => store.dispatch(removeDiagramThunk({ diagramType: 'ClassDiagram', index: 0 })));

    expect(stored(project)).toEqual(['Beta']);
    expect(store.getState().workspace.error).toBeNull();
  });

  it('stays out of a project opened meanwhile, which stays the latest one', async () => {
    const { project, store, editThen } = await openProject();
    const other = createDefaultProject('Other', '', 'me');
    other.currentDiagramType = 'ClassDiagram';
    ProjectStorageRepository.saveProject(other);

    await editThen(() => store.dispatch(loadProjectThunk(other.id)));

    expect(stored(other)).toEqual(['']);
    expect(stored(project)).toEqual(['Alpha', 'Beta']);
    expect(ProjectStorageRepository.getLatestProjectId()).toBe(other.id);
  });
});

/**
 * Two browser tabs on one project: the other one deleted the diagram shown here. The canvas stayed on the deleted
 * diagram, and the next edit was saved over the one that took its place.
 */
describe('a diagram deleted in another browser tab', () => {
  it('is replaced on the canvas, and its edits never reach the diagram that took its place', async () => {
    const { project, store, editors } = await openProject();
    const fromOtherTab: BesserProject = structuredClone(project);
    fromOtherTab.diagrams.ClassDiagram.shift();
    localStorage.setItem(`besser_project_${project.id}`, JSON.stringify(fromOtherTab));

    await act(async () => {
      store.dispatch(syncProjectFromStorage(ProjectStorageRepository.loadProject(project.id)!));
      editors[0].edit(withClass(editors[0].model, 'Edited'));
    });
    await waitFor(() => expect(editors).toHaveLength(2));

    expect(editors[1].model.nodes[0].data.name).toBe('Beta');
    expect(stored(project)).toEqual(['Beta']);
  });
});

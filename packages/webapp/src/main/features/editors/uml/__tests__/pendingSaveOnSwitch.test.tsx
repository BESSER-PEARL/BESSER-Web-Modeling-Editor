/**
 * An edit is saved 300 ms after it is made. Leaving the diagram within that time dropped it, because the save was
 * matched against the diagram active at that moment, which was already the next one.
 */

import React from 'react';
import { configureStore } from '@reduxjs/toolkit';
import { Provider } from 'react-redux';
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { UMLDiagramType } from '@besser/wme';

import {
  addDiagramThunk,
  isSavedByOtherTab,
  loadProjectThunk,
  removeDiagramThunk,
  switchDiagramIndexThunk,
  syncProjectFromOtherTab,
  syncProjectFromStorage,
  workspaceReducer,
} from '../../../../app/store/workspaceSlice';
import { createDefaultProject, createEmptyDiagram, type BesserProject } from '../../../../shared/types/project';
import { globalConfirm, setGlobalConfirmHandler, type GlobalConfirmOptions } from '../../../../shared/services/confirm/globalConfirm';
import { GlobalConfirmProvider } from '../../../../shared/services/confirm/GlobalConfirmProvider';
import { ProjectStorageRepository } from '../../../../shared/services/storage/ProjectStorageRepository';
import { BesserEditorProvider } from '../besser-editor-context';
import { BesserEditorComponent } from '../BesserEditorComponent';
// eslint-disable-next-line no-restricted-imports -- what the GitHub autosave writes
import { useFlushEditorModel } from '../../../github/hooks/useFlushEditorModel';
import oldProject from '../../../../shared/services/storage/__tests__/fixtures/project-before-quantum-bpmn.json';

vi.mock('../../../inter-diagram', () => ({
  useAgentDiagramLinker: () => null,
  useElementPickerProvider: () => null,
}));
vi.mock('../../../traceability', () => ({ useTraceabilityProvider: () => null }));

type FakeEditor = { model: any; restored: unknown[]; edit: (model: unknown) => void };

vi.mock('@besser/wme', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@besser/wme')>();
  class FakeEditor {
    nextRender = Promise.resolve();
    private shown: unknown = undefined;
    private onChange?: (model: unknown) => void;
    canvasView = { x: 5, y: 6, zoom: 0.5 };
    restored: unknown[] = [];
    // As the real one: subscribers hear of a model that is loaded, too.
    get model() {
      return this.shown;
    }
    set model(model: unknown) {
      this.shown = model;
      this.onChange?.(model);
    }
    edit(model: unknown) {
      this.model = model;
    }
    restoreView(view: unknown) {
      this.restored.push(view);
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

/**
 * Two browser tabs show the same diagram. The canvas kept the model it was opened with, and its next edit saved that
 * whole model over what the other tab had added.
 */
describe('a diagram changed in another browser tab', () => {
  const asked: GlobalConfirmOptions[] = [];
  let answer: (keepsThis: boolean) => void = () => {};
  beforeEach(() => {
    asked.length = 0;
    setGlobalConfirmHandler((options) => {
      asked.push(options);
      return new Promise<boolean>((resolve) => (answer = resolve));
    });
  });
  afterEach(() => setGlobalConfirmHandler(null));

  const names = (editor: FakeEditor) => editor.model.nodes.map((n: any) => n.data.name).join();
  const settled = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 350)));
  /** The other tab stores a change of the first diagram; `arrive` is its `storage` event reaching this tab. */
  const otherTab = (project: BesserProject, store: Awaited<ReturnType<typeof openProject>>['store'], change: (p: BesserProject) => void) => {
    const theirs = structuredClone(ProjectStorageRepository.loadProject(project.id)!);
    change(theirs);
    localStorage.setItem(`besser_project_${project.id}`, JSON.stringify(theirs));
    return {
      arrive: () => act(async () => { await store.dispatch(syncProjectFromOtherTab(ProjectStorageRepository.loadProject(project.id)!)); }),
    };
  };
  const theirClass = (p: BesserProject) => {
    p.diagrams.ClassDiagram[0].model = withClass(p.diagrams.ClassDiagram[0].model, 'Theirs');
  };

  it('is shown on the open canvas with the same view, and the next edit starts from it', async () => {
    const { project, store, editors } = await openProject();
    await otherTab(project, store, theirClass).arrive();

    expect(editors).toHaveLength(1);
    expect(names(editors[0])).toBe('Theirs');
    expect(editors[0].restored).toEqual([{ x: 5, y: 6, zoom: 0.5 }]);
    const written = localStorage.getItem(`besser_project_${project.id}`);
    await settled();
    // Showing it is no edit: nothing is saved, so two tabs do not answer each other for ever.
    expect(localStorage.getItem(`besser_project_${project.id}`)).toBe(written);

    act(() => editors[0].edit({ ...editors[0].model, nodes: [...editors[0].model.nodes, ...withClass({}, 'Mine').nodes] }));
    await settled();
    expect(stored(project)).toEqual(['Theirs,Mine', 'Beta']);
    expect(asked).toEqual([]);
  });

  it.each([
    ['keeps this version', true, 'Mine'],
    ['loads the other version', false, 'Theirs'],
  ])('is asked about when an edit here is not saved yet: the user %s', async (_label, keepsThis, expected) => {
    const { project, store, editors } = await openProject();
    act(() => editors[0].edit(withClass(editors[0].model, 'Mine')));
    await otherTab(project, store, theirClass).arrive();
    await settled();

    expect(asked).toHaveLength(1);
    expect(stored(project)).toEqual(['Theirs', 'Beta']);

    await act(async () => answer(keepsThis));
    await settled();
    expect(stored(project)).toEqual([expected, 'Beta']);
    expect(names(editors[0])).toBe(expected);
    expect(asked).toHaveLength(1);
  });

  it('is asked about when the edit is saved before the change of the other tab arrives', async () => {
    const { project, store, editors } = await openProject();
    act(() => editors[0].edit(withClass(editors[0].model, 'Mine')));
    const change = otherTab(project, store, theirClass);
    await settled();

    expect(asked).toHaveLength(1);
    expect(stored(project)).toEqual(['Theirs', 'Beta']);
    await change.arrive();
    expect(asked).toHaveLength(1);
    await act(async () => answer(false));
    expect(names(editors[0])).toBe('Theirs');
  });

  it('keeps the unsaved edit when the other tab also opened another diagram', async () => {
    const { project, store, editors } = await openProject();
    act(() => editors[0].edit(withClass(editors[0].model, 'Mine')));
    await otherTab(project, store, theirClass).arrive();
    await otherTab(project, store, (p) => (p.currentDiagramIndices.ClassDiagram = 1)).arrive();
    await waitFor(() => expect(editors).toHaveLength(2));
    expect(names(editors[1])).toBe('Beta');

    await act(async () => answer(true));
    await settled();
    expect(stored(project)).toEqual(['Mine', 'Beta']);
    expect(names(editors[1])).toBe('Beta');
  });

  it.each([
    ['this version', true, 'Mine'],
    ['the other version', false, 'Theirs'],
  ])('is shown by the editor opened while the user was asked, once %s is picked', async (_label, keepsThis, expected) => {
    const { project, store, editors } = await openProject();
    act(() => editors[0].edit(withClass(editors[0].model, 'Mine')));
    await otherTab(project, store, theirClass).arrive();
    for (const index of [1, 0]) {
      await otherTab(project, store, (p) => (p.currentDiagramIndices.ClassDiagram = index)).arrive();
      await waitFor(() => expect(editors).toHaveLength(3 - index));
    }
    expect(names(editors[2])).toBe('Theirs');
    act(() => editors[2].edit(editors[2].model)); // measured by the canvas
    await act(async () => answer(keepsThis));
    await settled();
    expect([stored(project), names(editors[2])]).toEqual([[expected, 'Beta'], expected]);

    act(() => editors[2].edit({ ...editors[2].model, nodes: [...editors[2].model.nodes, ...withClass({}, 'Next').nodes] }));
    await settled();
    expect(stored(project)).toEqual([`${expected},Next`, 'Beta']);
    expect(asked).toHaveLength(1);
  });

  // Two tabs that open a diagram for the first time both store the sizes they measured
  it.each([['after', true], ['before', false]] as const)('is not asked about when both tabs made the same change, saved %s its news arrive', async (_label, arrivesFirst) => {
    const { project, store, editors } = await openProject();
    act(() => editors[0].edit(withClass(editors[0].model, 'Theirs')));
    const change = otherTab(project, store, theirClass);
    if (arrivesFirst) await change.arrive();
    await settled();
    await change.arrive();
    expect(asked).toEqual([]);
    expect(stored(project)).toEqual(['Theirs', 'Beta']);
    act(() => editors[0].edit(withClass(editors[0].model, 'Mine')));
    await settled();
    expect(stored(project)).toEqual(['Mine', 'Beta']);
    expect(asked).toEqual([]);
  });

  it('is asked about when the other tab opened another diagram in the same moment', async () => {
    const { project, store, editors } = await openProject();
    act(() => editors[0].edit(withClass(editors[0].model, 'Mine')));
    await otherTab(project, store, (p) => { theirClass(p); p.currentDiagramIndices.ClassDiagram = 1; }).arrive();
    await settled();
    expect(asked).toHaveLength(1);
    expect(stored(project)).toEqual(['Theirs', 'Beta']);
    await act(async () => answer(true));
    await settled();
    expect(stored(project)).toEqual(['Mine', 'Beta']);
  });

  it('is left alone, and nothing is asked, when the other tab changed something else', async () => {
    const { project, store, editors } = await openProject();
    act(() => editors[0].edit(withClass(editors[0].model, 'Mine')));
    await otherTab(project, store, (p) => {
      p.name = 'Renamed';
      p.diagrams.ClassDiagram[1].model = withClass(p.diagrams.ClassDiagram[1].model, 'Gamma');
    }).arrive();
    await settled();
    expect(asked).toEqual([]);
    expect(stored(project)).toEqual(['Mine', 'Gamma']);
    expect(ProjectStorageRepository.loadProject(project.id)!.name).toBe('Renamed');
  });

  it.each([[true, 'Mine'], [false, 'Theirs']])('is not written by a GitHub autosave before the answer (keep: %s)', async (keepsThis, expected) => {
    const { project, store, editors } = await openProject();
    const { result: flush } = renderHook(() => useFlushEditorModel(), {
      wrapper: ({ children }) => (
        <BesserEditorProvider value={{ editor: editors[0] as any, setEditor: () => {} }}><Provider store={store}>{children}</Provider></BesserEditorProvider>
      ),
    });
    act(() => editors[0].edit(withClass(editors[0].model, 'Mine')));
    await otherTab(project, store, theirClass).arrive();
    await act(async () => flush.current());
    expect(stored(project)).toEqual(['Theirs', 'Beta']);

    await act(async () => answer(keepsThis));
    await settled();
    expect([stored(project), names(editors[0])]).toEqual([[expected, 'Beta'], expected]);
    act(() => editors[0].edit(withClass(editors[0].model, 'Next')));
    await act(async () => flush.current());
    expect(stored(project)).toEqual(['Next', 'Beta']);
  });

  describe('in the real dialog', () => {
    const newer = async () => {
      let first: Promise<boolean>;
      act(() => { first = globalConfirm({ title: 'Newer?', description: '' }); });
      expect(screen.getByText('Newer?')).toBeTruthy();
      fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
      expect(await first!).toBe(false);
    };
    const dismissals: [string, () => unknown][] = [
      ['Escape', () => fireEvent.keyDown(document.activeElement!, { key: 'Escape' })],
      ['a click outside', () => fireEvent.pointerDown(document.body)],
      ['a newer dialog', newer],
    ];
    it.each(dismissals.flatMap(([how, dismiss]) => [
      [how, dismiss, 'Keep this version', 'Mine'] as const,
      [how, dismiss, 'Load the other version', 'Theirs'] as const,
    ]))('stays a question after %s, until a button is clicked', async (_how, dismiss, button, expected) => {
      const { project, store, editors } = await openProject();
      render(<GlobalConfirmProvider />);
      act(() => editors[0].edit(withClass(editors[0].model, 'Mine')));
      await otherTab(project, store, theirClass).arrive();
      await settled();
      await dismiss();
      await settled();
      expect([stored(project), names(editors[0])]).toEqual([['Theirs', 'Beta'], 'Mine']);

      fireEvent.click(screen.getByRole('button', { name: button }));
      await settled();
      expect([stored(project), names(editors[0])]).toEqual([[expected, 'Beta'], expected]);
      expect(screen.queryByRole('dialog')).toBeNull();
    });
  });

  it('is not suspected in a project saved by an older version, which is converted again each time it is read', () => {
    const v3Models = import.meta.glob<{ default: any }>('../../../../../../../library/tests/fixtures/v3/*.json', { eager: true });
    const models = Object.values(v3Models).map((file) => file.default).filter((m) => m?.type === 'ClassDiagram' || m?.type === 'AgentDiagram');
    expect(models.length).toBeGreaterThan(1);
    for (const model of models) {
      const project: any = structuredClone(oldProject);
      const { id: _id, ...withoutId } = model;
      project.diagrams[model.type][0].model = withoutId;
      localStorage.setItem(`besser_project_${project.id}`, JSON.stringify(project));
      const opened = ProjectStorageRepository.loadProject(project.id)!;
      const target = { projectId: project.id, diagramType: model.type, diagramId: project.diagrams[model.type][0].id };
      expect((opened.diagrams[target.diagramType as 'ClassDiagram'][0].model as any).nodes.length).toBeGreaterThan(0);
      vi.spyOn(Date, 'now').mockReturnValueOnce(1);
      expect(isSavedByOtherTab(opened, target)).toBe(false);
    }
  });
});

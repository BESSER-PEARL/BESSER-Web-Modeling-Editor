import { beforeEach, describe, expect, it } from 'vitest';
import { configureStore } from '@reduxjs/toolkit';
import { UMLDiagramType } from '@besser/wme';
import { addDiagramThunk, createProjectThunk, openDiagramThunk, switchDiagramTypeThunk, workspaceReducer } from '../workspaceSlice';
import { ALL_DIAGRAM_TYPES } from '../../../shared/types/project';
import { ProjectStorageRepository } from '../../../shared/services/storage/ProjectStorageRepository';

const makeStore = async () => {
  const store = configureStore({ reducer: { workspace: workspaceReducer } });
  await store.dispatch(createProjectThunk({ name: 'Switch', description: '', owner: 'test' })).unwrap();
  return store;
};

describe('switchDiagramTypeThunk', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  // Issue #653: the assistant switches with 'BPMN', which used to fall back to
  // ClassDiagram, so a generated BPMN model overwrote the class diagram.
  it('opens the BPMN diagram when given the project name BPMN', async () => {
    const store = await makeStore();
    await store.dispatch(switchDiagramTypeThunk({ diagramType: 'BPMN' })).unwrap();
    expect(store.getState().workspace.activeDiagramType).toBe('BPMN');
    expect(store.getState().workspace.project?.currentDiagramType).toBe('BPMN');
  });

  it('still accepts the editor name of BPMN', async () => {
    const store = await makeStore();
    await store.dispatch(switchDiagramTypeThunk({ diagramType: UMLDiagramType.BPMN })).unwrap();
    expect(store.getState().workspace.activeDiagramType).toBe('BPMN');
  });

  it('opens every project diagram type by its project name', async () => {
    const store = await makeStore();
    for (const type of ALL_DIAGRAM_TYPES) {
      await store.dispatch(switchDiagramTypeThunk({ diagramType: type })).unwrap();
      expect(store.getState().workspace.activeDiagramType).toBe(type);
    }
  });
});

describe('openDiagramThunk', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  const openedWhile = async (store: Awaited<ReturnType<typeof makeStore>>, open: () => Promise<unknown>) => {
    const opened: string[] = [];
    const unsubscribe = store.subscribe(() => {
      const { activeDiagram, activeDiagramType, activeDiagramIndex } = store.getState().workspace;
      const shown = `${activeDiagramType} ${activeDiagramIndex} ${activeDiagram?.title}`;
      if (opened[opened.length - 1] !== shown) opened.push(shown);
    });
    await open();
    unsubscribe();
    return opened;
  };

  it('shows no other diagram of the type on the way', async () => {
    const store = await makeStore();
    await store.dispatch(addDiagramThunk({ diagramType: 'ClassDiagram', title: 'Used' })).unwrap();
    await store.dispatch(addDiagramThunk({ diagramType: 'ClassDiagram', title: 'Imported' })).unwrap();
    await store.dispatch(switchDiagramTypeThunk({ diagramType: 'GUINoCodeDiagram' })).unwrap();
    const pages = store.getState().workspace.activeDiagram?.title;

    const opened = await openedWhile(store, () =>
      store.dispatch(openDiagramThunk({ diagramType: 'ClassDiagram', index: 1 })).unwrap());

    expect(opened).toEqual([`GUINoCodeDiagram 0 ${pages}`, 'ClassDiagram 1 Used']);
    const { project } = store.getState().workspace;
    expect(project).toMatchObject({ currentDiagramType: 'ClassDiagram', currentDiagramIndices: { ClassDiagram: 1 } });
    expect(ProjectStorageRepository.loadProject(project!.id)).toMatchObject({
      currentDiagramType: 'ClassDiagram', currentDiagramIndices: { ClassDiagram: 1 },
    });
  });

  it('stays where it is when there is no such diagram', async () => {
    const store = await makeStore();
    await store.dispatch(switchDiagramTypeThunk({ diagramType: 'GUINoCodeDiagram' })).unwrap();
    await expect(store.dispatch(openDiagramThunk({ diagramType: 'ClassDiagram', index: 7 })).unwrap()).rejects.toThrow();
    const { project, activeDiagramType } = store.getState().workspace;
    expect(activeDiagramType).toBe('GUINoCodeDiagram');
    expect(ProjectStorageRepository.loadProject(project!.id)?.currentDiagramType).toBe('GUINoCodeDiagram');
  });
});

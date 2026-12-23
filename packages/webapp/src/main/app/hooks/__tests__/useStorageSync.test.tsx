/**
 * Cross-tab sync during the 9.0 upgrade: an 8.x editor still open in another
 * tab cannot read v4 models, shows a migrated diagram as empty and autosaves
 * it back as an empty v3 model. This tab must keep its own copy of such a
 * diagram instead of syncing the loss in.
 */
import React from 'react';
import { act, renderHook, waitFor } from '@testing-library/react';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { UMLDiagramType } from '@besser/wme';

const toastWarning = vi.hoisted(() => vi.fn());
vi.mock('react-toastify', () => ({ toast: { warning: toastWarning } }));

import { useStorageSync } from '../useStorageSync';
import { workspaceReducer, type WorkspaceState } from '../../store/workspaceSlice';
import { ProjectStorageRepository } from '../../../shared/services/storage/ProjectStorageRepository';
import { createDefaultProject, createEmptyDiagram, getActiveDiagram, type BesserProject } from '../../../shared/types/project';
import { localStorageProjectPrefix } from '../../../shared/constants/constant';

const v3Class = (elements: Record<string, unknown>) => ({
  version: '3.0.0',
  type: 'ClassDiagram',
  size: { width: 400, height: 300 },
  interactive: { elements: {}, relationships: {} },
  elements,
  relationships: {},
  assessments: {},
});
const V3_BOOK = {
  c1: { id: 'c1', name: 'Book', type: 'Class', owner: null, bounds: { x: 0, y: 0, width: 160, height: 100 } },
};
const V4_NODE = { id: 'n1', type: 'class', position: { x: 0, y: 0 }, width: 160, height: 100, data: { name: 'Order', attributes: [], methods: [] } };

const classModel = (project: BesserProject) => project.diagrams.ClassDiagram[0].model as Record<string, any>;

/** This tab: `project` is open and stored. */
function openInThisTab(project: BesserProject) {
  ProjectStorageRepository.saveProject(project);
  const initial = workspaceReducer(undefined, { type: '@@init' });
  const workspace: WorkspaceState = {
    ...initial,
    project,
    activeDiagramType: 'ClassDiagram',
    activeDiagramIndex: 0,
    activeDiagram: getActiveDiagram(project, 'ClassDiagram')!,
  };
  const store = configureStore({ reducer: { workspace: workspaceReducer }, preloadedState: { workspace } });
  const wrapper = ({ children }: { children: React.ReactNode }) => <Provider store={store}>{children}</Provider>;
  renderHook(() => useStorageSync(), { wrapper });
  return store;
}

/** The other tab saves `project`: localStorage changes and this tab gets the `storage` event. */
function saveFromOtherTab(project: unknown) {
  const id = (project as BesserProject).id;
  const key = `${localStorageProjectPrefix}${id}`;
  const newValue = JSON.stringify(project);
  localStorage.setItem(key, newValue);
  act(() => {
    window.dispatchEvent(new StorageEvent('storage', { key, newValue }));
  });
}

beforeEach(() => {
  localStorage.clear();
  toastWarning.mockReset();
});

describe('useStorageSync: a change from another tab', () => {
  it("keeps this tab's diagram when an old editor tab saves it back as an empty v3 model", () => {
    const project = createDefaultProject('Shop', '', 'me');
    classModel(project).nodes = [V4_NODE];
    const store = openInThisTab(project);

    const fromOldTab = JSON.parse(JSON.stringify(project));
    fromOldTab.diagrams.ClassDiagram[0].model = v3Class({});
    saveFromOtherTab(fromOldTab);

    expect(classModel(store.getState().workspace.project!).nodes).toEqual([V4_NODE]);
    const stored = ProjectStorageRepository.loadProject(project.id)!;
    expect(classModel(stored).nodes).toEqual([V4_NODE]);
    expect(classModel(stored).elements).toBeUndefined();
    expect(toastWarning).toHaveBeenCalledTimes(1);
    // The empty save is not mistaken for the pre-migration copy.
    expect(localStorage.getItem(ProjectStorageRepository.v3BackupKey(project.id))).toBeNull();
  });

  it("still takes the other tab's changes to diagrams it could read", () => {
    const project = createDefaultProject('Shop', '', 'me');
    classModel(project).nodes = [V4_NODE];
    const store = openInThisTab(project);

    const fromOldTab = JSON.parse(JSON.stringify(project));
    fromOldTab.name = 'Renamed';
    fromOldTab.diagrams.ClassDiagram[0].model = v3Class({});
    saveFromOtherTab(fromOldTab);

    expect(store.getState().workspace.project!.name).toBe('Renamed');
    expect(classModel(store.getState().workspace.project!).nodes).toEqual([V4_NODE]);
  });

  it('takes a v3 model for a diagram this tab holds empty, as before', () => {
    const project = createDefaultProject('Shop', '', 'me');
    const store = openInThisTab(project);

    const fromOldTab = JSON.parse(JSON.stringify(project));
    fromOldTab.diagrams.ClassDiagram[0].model = v3Class(V3_BOOK);
    saveFromOtherTab(fromOldTab);

    const nodes = classModel(store.getState().workspace.project!).nodes as Array<{ data: { name: string } }>;
    expect(nodes.map((n) => n.data.name)).toEqual(['Book']);
    expect(toastWarning).not.toHaveBeenCalled();
  });

  it('takes a v4 change, even one that empties the diagram', () => {
    const project = createDefaultProject('Shop', '', 'me');
    classModel(project).nodes = [V4_NODE];
    const store = openInThisTab(project);

    const fromNewTab = JSON.parse(JSON.stringify(project));
    fromNewTab.diagrams.ClassDiagram[0].model.nodes = [];
    saveFromOtherTab(fromNewTab);

    expect(classModel(store.getState().workspace.project!).nodes).toEqual([]);
    expect(toastWarning).not.toHaveBeenCalled();
  });
});

/**
 * Two tabs of this editor on one project. The canvas kept showing the diagram the other tab had left or deleted,
 * while the tab bar already named the next one.
 */
describe('useStorageSync: the diagram shown here', () => {
  const twoDiagrams = () => {
    const project = createDefaultProject('Shop', '', 'me');
    project.currentDiagramType = 'ClassDiagram';
    project.diagrams.ClassDiagram.push(createEmptyDiagram('B', UMLDiagramType.ClassDiagram));
    return { project, store: openInThisTab(project), copy: JSON.parse(JSON.stringify(project)) as BesserProject };
  };

  it('rebuilds the editor when the other tab deleted the shown diagram', async () => {
    const { project, store, copy } = twoDiagrams();
    const revision = store.getState().workspace.editorRevision;
    copy.diagrams.ClassDiagram.shift();

    saveFromOtherTab(copy);

    await waitFor(() => expect(store.getState().workspace.editorRevision).toBe(revision + 1));
    expect(store.getState().workspace.activeDiagram?.id).toBe(project.diagrams.ClassDiagram[1].id);
  });

  it('rebuilds the editor when the other tab switched to another diagram', async () => {
    const { project, store, copy } = twoDiagrams();
    const revision = store.getState().workspace.editorRevision;
    copy.currentDiagramIndices.ClassDiagram = 1;

    saveFromOtherTab(copy);

    await waitFor(() => expect(store.getState().workspace.editorRevision).toBe(revision + 1));
    expect(store.getState().workspace.activeDiagram?.id).toBe(project.diagrams.ClassDiagram[1].id);
  });

  it('keeps the editor when the same diagram stays active', () => {
    const { store, copy } = twoDiagrams();
    const revision = store.getState().workspace.editorRevision;
    copy.name = 'Renamed';
    copy.diagrams.ClassDiagram.push(createEmptyDiagram('C', UMLDiagramType.ClassDiagram));

    saveFromOtherTab(copy);

    expect(store.getState().workspace.project?.name).toBe('Renamed');
    expect(store.getState().workspace.editorRevision).toBe(revision);
  });
});

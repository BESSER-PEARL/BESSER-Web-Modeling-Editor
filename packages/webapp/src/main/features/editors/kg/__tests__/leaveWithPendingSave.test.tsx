/* @vitest-environment jsdom */
/**
 * The graph editor saves its last change while it unmounts. `useStorageSync` still held the project being left, so
 * that save put the old project back over the one just created. Runs with the real store, storage and sync.
 */
import React from 'react';
import { configureStore } from '@reduxjs/toolkit';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { Provider } from 'react-redux';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../CytoscapeCanvas', () => ({
  CytoscapeCanvas: React.forwardRef<unknown, any>(({ model, onChange }, _ref) => (
    <button
      data-testid="add-node"
      onClick={() => onChange({ ...model, nodes: [...model.nodes, { id: 'added', nodeType: 'class', label: 'Added' }] })}
    />
  )),
}));
vi.mock('../KnowledgeGraphNodeList', () => ({ KnowledgeGraphNodeList: () => null }));
vi.mock('../KnowledgeGraphInspector', () => ({ KnowledgeGraphInspector: () => null }));
vi.mock('../KnowledgeGraphPalette', () => ({ KnowledgeGraphPalette: () => null }));
vi.mock('../KgCanvasControls', () => ({ KgCanvasControls: () => null }));
vi.mock('../KgDeleteConfirmDialog', () => ({ KgDeleteConfirmDialog: () => null }));
vi.mock('../../uml/BesserEditorComponent', () => ({ BesserEditorComponent: () => null }));

import { useStorageSync } from '../../../../app/hooks/useStorageSync';
import {
  createProjectThunk,
  loadProjectThunk,
  switchDiagramTypeThunk,
  workspaceReducer,
} from '../../../../app/store/workspaceSlice';
import { ProjectStorageRepository } from '../../../../shared/services/storage/ProjectStorageRepository';
import { createDefaultProject, type BesserProject } from '../../../../shared/types/project';
import { EditorView } from '../../EditorView';

const App = () => {
  useStorageSync();
  return <EditorView />;
};

const graphIn = (project: BesserProject) =>
  (project.diagrams.KnowledgeGraphDiagram[0].model as { nodes: Array<{ id: string }> }).nodes.map((n) => n.id);

/** Project "Old" open on its graph, with a node added and not saved yet. */
async function withPendingSave() {
  const old = createDefaultProject('Old', '', 'me');
  old.currentDiagramType = 'KnowledgeGraphDiagram';
  ProjectStorageRepository.saveProject(old);
  const store = configureStore({ reducer: { workspace: workspaceReducer } });
  await store.dispatch(loadProjectThunk(old.id));
  render(
    <Provider store={store}>
      <MemoryRouter>
        <App />
      </MemoryRouter>
    </Provider>,
  );
  fireEvent.click(await screen.findByTestId('add-node'));
  const openProject = () => store.getState().workspace.project!;
  return { old, store, openProject };
}

describe('leaving a knowledge graph with a pending save', () => {
  beforeEach(() => localStorage.clear());

  it('opens the project just created', async () => {
    const { old, store, openProject } = await withPendingSave();

    await act(async () => void (await store.dispatch(createProjectThunk({ name: 'New', description: '', owner: 'me' }))));

    expect(openProject().name).toBe('New');
    expect(ProjectStorageRepository.getLatestProjectId()).toBe(openProject().id);
    expect(graphIn(ProjectStorageRepository.loadProject(old.id)!)).toEqual(['added']);
  });

  it('opens the project just loaded', async () => {
    const other = createDefaultProject('Other', '', 'me');
    ProjectStorageRepository.saveProject(other);
    const { old, store, openProject } = await withPendingSave();

    await act(async () => void (await store.dispatch(loadProjectThunk(other.id))));

    expect(openProject().name).toBe('Other');
    expect(ProjectStorageRepository.getLatestProjectId()).toBe(other.id);
    expect(graphIn(ProjectStorageRepository.loadProject(old.id)!)).toEqual(['added']);
  });

  it('brings the change to the store when the project stays open', async () => {
    const { old, store, openProject } = await withPendingSave();

    await act(async () => void (await store.dispatch(switchDiagramTypeThunk({ diagramType: 'ClassDiagram' }))));

    expect(store.getState().workspace.activeDiagramType).toBe('ClassDiagram');
    expect(graphIn(openProject())).toEqual(['added']);
    expect(graphIn(ProjectStorageRepository.loadProject(old.id)!)).toEqual(['added']);
  });
});

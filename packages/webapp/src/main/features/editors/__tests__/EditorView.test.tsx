/**
 * The GUI, quantum and Knowledge Graph editors were keyed by tab position. Deleting the active first tab puts the
 * next diagram at the same position, so the deleted diagram's editor stayed open and its edits were thrown away.
 */

import React, { useState } from 'react';
import { configureStore } from '@reduxjs/toolkit';
import { Provider } from 'react-redux';
import { act, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { loadProjectThunk, removeDiagramThunk, selectActiveDiagram, workspaceReducer } from '../../../app/store/workspaceSlice';
import { useAppSelector } from '../../../app/store/hooks';
import { createDefaultProject, createEmptyDiagram, DIAGRAM_KIND_BY_TYPE, type SupportedDiagramType } from '../../../shared/types/project';
import { ProjectStorageRepository } from '../../../shared/services/storage/ProjectStorageRepository';
import { EditorView } from '../EditorView';

const FakeEditor = vi.hoisted(() => ({ current: (() => null) as React.FC }));
vi.mock('../gui', () => ({ GraphicalUIEditor: () => <FakeEditor.current /> }));
vi.mock('../kg', () => ({ KnowledgeGraphEditor: () => <FakeEditor.current /> }));
vi.mock('../quantum/QuantumEditorComponent', () => ({ QuantumEditorComponent: () => <FakeEditor.current /> }));
vi.mock('../uml/BesserEditorComponent', () => ({ BesserEditorComponent: () => null }));

/** Shows the diagram that was active when it was mounted, like the real editors. */
const FakeCanvas: React.FC = () => {
  const active = useAppSelector(selectActiveDiagram);
  const [shown] = useState(active?.title);
  return <p data-testid="canvas">{shown}</p>;
};
FakeEditor.current = FakeCanvas;

beforeEach(() => localStorage.clear());

describe('EditorView', () => {
  it.each<SupportedDiagramType>(['GUINoCodeDiagram', 'QuantumCircuitDiagram', 'KnowledgeGraphDiagram'])(
    'opens the next %s when the active first one is deleted',
    async (type) => {
      const project = createDefaultProject('P', '', 'me');
      project.currentDiagramType = type;
      project.diagrams[type] = ['First', 'Second'].map((title) => createEmptyDiagram(title, null, DIAGRAM_KIND_BY_TYPE[type]));
      project.currentDiagramIndices[type] = 0;
      ProjectStorageRepository.saveProject(project);
      const store = configureStore({
        reducer: { workspace: workspaceReducer },
        middleware: (getDefault) => getDefault({ serializableCheck: false, immutableCheck: false }),
      });
      await store.dispatch(loadProjectThunk(project.id));
      render(
        <Provider store={store}>
          <EditorView />
        </Provider>,
      );
      expect((await screen.findByTestId('canvas')).textContent).toBe('First');

      await act(async () => {
        await store.dispatch(removeDiagramThunk({ diagramType: type, index: 0 }));
      });

      await waitFor(() => expect(screen.getByTestId('canvas').textContent).toBe('Second'));
    },
  );
});

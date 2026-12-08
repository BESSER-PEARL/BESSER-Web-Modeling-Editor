import { beforeEach, describe, expect, it } from 'vitest';
import { configureStore } from '@reduxjs/toolkit';
import {
  addDiagramThunk,
  createProjectThunk,
  removeDiagramThunk,
  renameDiagramThunk,
  setTraceabilityEnabledThunk,
  updateDiagramModelThunk,
  workspaceReducer,
} from '../workspaceSlice';
import { loadProjectTrace, setTraceStorage } from '../../../shared/traceability/traceStore';
import { memoryTraceStorage } from '../../../shared/traceability/traceDatabase';
import { indexTrace, isDeleted } from '../../../shared/traceability/traceQueries';
import type { ModelArtifact } from '../../../shared/types/traceability';
import { changesOf } from '../../../shared/types/traceability';

const book = {
  version: '4.0.0',
  id: 'library',
  title: 'Library',
  type: 'ClassDiagram',
  assessments: {},
  edges: [],
  nodes: [
    {
      id: 'c1',
      type: 'class',
      position: { x: 0, y: 0 },
      width: 100,
      height: 60,
      measured: { width: 100, height: 60 },
      data: { name: 'Book', attributes: [], methods: [] },
    },
  ],
};

/** A project that records traces, with one class diagram the trace knows (Book was drawn on it). */
const tracedProject = async (recording = true) => {
  const store = configureStore({ reducer: { workspace: workspaceReducer } });
  await store.dispatch(createProjectThunk({ name: 'Library', description: '', owner: 'Ada' })).unwrap();
  await store.dispatch(setTraceabilityEnabledThunk(true)).unwrap();
  await store.dispatch(updateDiagramModelThunk({ model: book as never })).unwrap();
  if (!recording) await store.dispatch(setTraceabilityEnabledThunk(false)).unwrap();
  const project = store.getState().workspace.project!;
  return { store, projectId: project.id, diagramId: project.diagrams.ClassDiagram[0].id };
};

// Reading through loadProjectTrace waits for the updates queued while the trace was loading.
const diagramArtifact = async (projectId: string, diagramId: string) =>
  (await loadProjectTrace(projectId)).artifacts.find(
    (a): a is ModelArtifact => a.type === 'ModelArtifact' && a.elementId === diagramId,
  )!;

const diagramChanges = async (projectId: string, diagramId: string) => {
  const artifact = await diagramArtifact(projectId, diagramId);
  return (await loadProjectTrace(projectId)).operations.flatMap(changesOf).filter((c) => c.artifactId === artifact.id);
};

describe('diagram renames and deletions in the trace', () => {
  beforeEach(() => {
    localStorage.clear();
    setTraceStorage(memoryTraceStorage());
  });

  it('records a rename from the diagram tabs', async () => {
    const { store, projectId, diagramId } = await tracedProject();
    await store
      .dispatch(renameDiagramThunk({ diagramType: 'ClassDiagram', index: 0, newTitle: 'Library model' }))
      .unwrap();
    expect((await diagramArtifact(projectId, diagramId)).name).toBe('Library model');
    expect(await diagramChanges(projectId, diagramId)).toEqual([
      expect.objectContaining({ kind: 'UPDATED', feature: 'name', newValue: 'Library model' }),
    ]);
  });

  it('records a rename from the title field', async () => {
    const { store, projectId, diagramId } = await tracedProject();
    await store.dispatch(updateDiagramModelThunk({ title: 'Catalogue' })).unwrap();
    expect((await diagramArtifact(projectId, diagramId)).name).toBe('Catalogue');
  });

  it('records a deletion, which also marks the diagram elements deleted', async () => {
    const { store, projectId, diagramId } = await tracedProject();
    await store.dispatch(addDiagramThunk({ diagramType: 'ClassDiagram', title: 'Spare' })).unwrap();
    await store.dispatch(removeDiagramThunk({ diagramType: 'ClassDiagram', index: 0 })).unwrap();
    expect((await diagramChanges(projectId, diagramId)).map((c) => c.kind)).toEqual(['DELETED']);
    const index = indexTrace(await loadProjectTrace(projectId));
    const bookArtifact = (await loadProjectTrace(projectId)).artifacts.find((a) => a.name === 'Book')!;
    expect(isDeleted(index, bookArtifact.id)).toBe(true);
  });

  it('records nothing while recording is off', async () => {
    const { store, projectId, diagramId } = await tracedProject(false);
    await store.dispatch(renameDiagramThunk({ diagramType: 'ClassDiagram', index: 0, newTitle: 'Renamed' })).unwrap();
    expect(await diagramChanges(projectId, diagramId)).toEqual([]);

    await store.dispatch(setTraceabilityEnabledThunk(true)).unwrap();
    // A diagram added while recording is known to the trace from its creation: a rename right after it is folded
    // into the creation, as for any element.
    const added = await store
      .dispatch(addDiagramThunk({ diagramType: 'ClassDiagram', title: 'Never edited' }))
      .unwrap();
    await store
      .dispatch(renameDiagramThunk({ diagramType: 'ClassDiagram', index: 1, newTitle: 'Still never edited' }))
      .unwrap();
    expect((await diagramChanges(projectId, added.diagram.id)).map((c) => [c.kind, c.newValue])).toEqual([
      ['CREATED', 'Still never edited'],
    ]);
  });
});

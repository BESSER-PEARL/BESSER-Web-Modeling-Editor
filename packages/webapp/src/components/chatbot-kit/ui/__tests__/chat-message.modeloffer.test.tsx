/**
 * The finished card of an edit run that changed the model offers that model: it lists what
 * the run added, "Update my diagram" loads it into the open project, "Not now" folds the
 * offer to one line that opens it again, and a canvas changed since the run started gets a warning and "Replace my diagram".
 */
import React from 'react';
import { configureStore } from '@reduxjs/toolkit';
import { Provider } from 'react-redux';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ChatMessage } from '../chat-message';
import { specDrivenReducer } from '@/main/features/spec-driven/state/specDrivenSlice';
import type { SpecDrivenMessageState } from '@/main/features/spec-driven/types';
import { loadProjectThunk, workspaceReducer } from '@/main/app/store/workspaceSlice';
import { ProjectStorageRepository } from '@/main/shared/services/storage/ProjectStorageRepository';
import { modelFingerprint } from '@/main/shared/services/storage/projectGitHubLink';
import { readRunModelOutcome, recordRunSeedModel } from '@/main/shared/services/storage/specDrivenRunRecords';
import { createDefaultProject, type BesserProject } from '@/main/shared/types/project';

const get = vi.hoisted(() => vi.fn());
vi.mock('@/main/shared/api/api-client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/main/shared/api/api-client')>();
  return { ...actual, apiClient: { get } };
});
vi.mock('react-toastify', () => ({ toast: { info: vi.fn(), error: vi.fn(), success: vi.fn(), warn: vi.fn() } }));

const RUN_ID = 'c'.repeat(32);
const CHANGE = 'class Payment added from the request';

const classModel = (elements: Record<string, unknown>) => ({
  version: '3.0.0', type: 'ClassDiagram', size: { width: 800, height: 600 }, elements, relationships: {},
  interactive: { elements: {}, relationships: {} }, assessments: {},
});
const book = { id: 'cls-book', name: 'Book', type: 'Class', owner: null, bounds: { x: 0, y: 0, width: 160, height: 100 }, attributes: [], methods: [] };
const payment = { ...book, id: 'cls-payment', name: 'Payment' };

let project: BesserProject;

async function renderCard() {
  const store = configureStore({ reducer: { workspace: workspaceReducer, specDriven: specDrivenReducer } });
  await store.dispatch(loadProjectThunk(project.id));
  const card: SpecDrivenMessageState = {
    runId: RUN_ID, phases: [], warnings: [], text: '', status: 'done', fileName: 'app.zip', isZip: true,
    runMode: 'modify', modelChanges: [CHANGE], updatedModel: { changes: [CHANGE] },
  };
  render(
    <Provider store={store}>
      <ChatMessage id="m1" role="assistant" content="" specDriven={card} isStreaming={false} />
    </Provider>,
  );
  return store;
}

const storedClasses = () =>
  Object.keys((ProjectStorageRepository.loadProject(project.id)!.diagrams.ClassDiagram[0].model as { elements: object }).elements);

beforeEach(() => {
  localStorage.clear();
  get.mockReset();
  project = createDefaultProject('Library', '', 'me');
  project.diagrams.ClassDiagram[0] = { ...project.diagrams.ClassDiagram[0], id: 'cd1', model: classModel({ 'cls-book': book }) as never };
  ProjectStorageRepository.saveProject(project);
  get.mockResolvedValue({
    run_id: RUN_ID,
    project_export: {
      ...project, currentDiagramIndices: { ClassDiagram: 0 },
      diagrams: { ClassDiagram: [{ id: 'cd1', title: 'Class Diagram', model: classModel({ 'cls-book': book, 'cls-payment': payment }) }] },
    },
  });
});

afterEach(cleanup);

describe('the run card offers the model the run changed', () => {
  it('lists what the run added and loads it on "Update my diagram"', async () => {
    recordRunSeedModel(RUN_ID, modelFingerprint(ProjectStorageRepository.loadProject(project.id)!));
    const store = await renderCard();

    const offer = screen.getByRole('region', { name: 'The run added to the model' });
    expect(offer.textContent).toContain(CHANGE);
    fireEvent.click(screen.getByRole('button', { name: 'Update my diagram' }));

    await waitFor(() => expect(screen.queryByRole('region', { name: 'The run added to the model' })).toBeNull());
    expect(storedClasses()).toContain('cls-payment');
    const shown = store.getState().workspace.project!.diagrams.ClassDiagram[0].model as { elements: object };
    expect(Object.keys(shown.elements)).toContain('cls-payment');
  });

  it('folds the offer on "Not now", leaves the diagram as it is, and keeps it reachable after a reload', async () => {
    recordRunSeedModel(RUN_ID, modelFingerprint(ProjectStorageRepository.loadProject(project.id)!));
    await renderCard();

    fireEvent.click(screen.getByRole('button', { name: 'Not now' }));

    expect(screen.queryByRole('button', { name: 'Update my diagram' })).toBeNull();
    expect(readRunModelOutcome(RUN_ID).closed).toBe(true);
    expect(get).not.toHaveBeenCalled();
    expect(storedClasses()).toEqual(['cls-book']);

    cleanup();
    await renderCard();
    fireEvent.click(screen.getByRole('button', { name: 'Show what the run added to the model' }));

    expect(screen.getByRole('region', { name: 'The run added to the model' }).textContent).toContain(CHANGE);
    fireEvent.click(screen.getByRole('button', { name: 'Update my diagram' }));
    await waitFor(() => expect(storedClasses()).toContain('cls-payment'));
  });

  it('warns before replacing a diagram changed since the run started, and replaces it only when asked', async () => {
    recordRunSeedModel(RUN_ID, 'the model before an edit');
    await renderCard();

    expect(screen.getByText(/changes you made to it since the run started are lost/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Update my diagram' })).toBeNull();
    expect(storedClasses()).toEqual(['cls-book']);

    fireEvent.click(screen.getByRole('button', { name: 'Replace my diagram' }));

    await waitFor(() => expect(storedClasses()).toContain('cls-payment'));
  });
});

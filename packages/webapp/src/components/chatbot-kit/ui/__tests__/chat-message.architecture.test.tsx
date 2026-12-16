/** The run card says what became of the architecture plan, from the start of the run, and opens, adds or updates its diagram. */
import React from 'react';
import { configureStore } from '@reduxjs/toolkit';
import { Provider } from 'react-redux';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ChatMessage } from '../chat-message';
import { specDrivenReducer } from '@/main/features/spec-driven/state/specDrivenSlice';
import type { PlannedArchitecture, SpecDrivenMessageState } from '@/main/features/spec-driven/types';
import { loadProjectThunk, workspaceReducer } from '@/main/app/store/workspaceSlice';
import { ProjectStorageRepository } from '@/main/shared/services/storage/ProjectStorageRepository';
import { createDefaultProject, type BesserProject, type ProjectDiagram } from '@/main/shared/types/project';

const get = vi.hoisted(() => vi.fn());
const confirm = vi.hoisted(() => vi.fn());
vi.mock('@/main/shared/api/api-client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/main/shared/api/api-client')>();
  return { ...actual, apiClient: { get } };
});
vi.mock('@/main/shared/services/confirm/globalConfirm', () => ({ globalConfirm: confirm }));
vi.mock('react-toastify', () => ({ toast: { info: vi.fn(), error: vi.fn(), success: vi.fn(), warn: vi.fn() } }));

const RUN_ID = 'e'.repeat(32);
const model = (name: string) => ({
  version: '4.0.0', type: 'ComponentDiagram', edges: [], assessments: {},
  nodes: [{ id: 'n1', type: 'component', position: { x: 0, y: 0 }, width: 160, height: 100, data: { name } }],
});
const version = (plannedBy: string, name: string) =>
  ({ id: 'plan', title: 'Planned architecture', model: model(name), plannedBy, lastUpdate: '' }) as unknown as ProjectDiagram;

let project: BesserProject;

async function renderCard(architecture?: PlannedArchitecture, more: Partial<SpecDrivenMessageState> = {}) {
  ProjectStorageRepository.saveProject(project);
  const store = configureStore({ reducer: { workspace: workspaceReducer, specDriven: specDrivenReducer } });
  await store.dispatch(loadProjectThunk(project.id));
  const card: SpecDrivenMessageState = {
    runId: RUN_ID, phases: [], warnings: [], text: '', status: 'done', fileName: 'app.zip', isZip: true, architecture, ...more,
  };
  render(
    <Provider store={store}>
      <ChatMessage id="m1" role="assistant" content="" specDriven={card} isStreaming={false} />
    </Provider>,
  );
  return store;
}
const nameOf = (of: BesserProject) =>
  (of.diagrams.ComponentDiagram[0].model as unknown as ReturnType<typeof model>).nodes[0].data.name;
const region = () => screen.queryByRole('region', { name: 'Planned architecture' });

beforeEach(() => {
  localStorage.clear();
  get.mockReset();
  confirm.mockReset();
  project = createDefaultProject('Shop', '', 'me');
});
afterEach(cleanup);

describe('the planned architecture on the run card', () => {
  it('is absent when the project does not ask for a plan', async () => {
    await renderCard();
    expect(region()).toBeNull();
  });

  it('lists the components and opens the diagram the project holds', async () => {
    project.diagrams.ComponentDiagram = [version('run-1', 'FastAPI backend')];
    const store = await renderCard({
      status: 'planned', components: ['React frontend', 'FastAPI backend'], diagramId: 'plan', plannedBy: 'run-1' });
    expect(region()!.textContent).toContain('React frontend, FastAPI backend');
    fireEvent.click(screen.getByRole('button', { name: 'Open the diagram' }));
    await waitFor(() => expect(store.getState().workspace.activeDiagram?.id).toBe('plan'));
    expect(store.getState().workspace.activeDiagramType).toBe('ComponentDiagram');
  });

  it('adds the diagram when the project lacks it', async () => {
    get.mockResolvedValue({ run_id: RUN_ID, diagram: version('run-1', 'FastAPI backend') });
    await renderCard({ status: 'planned', components: ['FastAPI backend'], diagramId: 'plan', plannedBy: 'run-1' });
    fireEvent.click(screen.getByRole('button', { name: 'Add the diagram to the project' }));
    await screen.findByRole('button', { name: 'Open the diagram' });
    expect(confirm).not.toHaveBeenCalled();
    expect(nameOf(ProjectStorageRepository.loadProject(project.id)!)).toBe('FastAPI backend');
  });

  it('asks before it replaces the diagram an edit changed', async () => {
    project.diagrams.ComponentDiagram = [version('run-1', 'Old')];
    get.mockResolvedValue({ run_id: RUN_ID, diagram: version('run-2', 'New') });
    await renderCard({ status: 'updated', components: ['New'], diagramId: 'plan', plannedBy: 'run-2', replaces: 'run-1' });
    const update = screen.getByRole('button', { name: 'Update the diagram' });

    confirm.mockResolvedValueOnce(false);
    fireEvent.click(update);
    await waitFor(() => expect(confirm).toHaveBeenCalledTimes(1));
    expect(get).not.toHaveBeenCalled();
    expect(nameOf(ProjectStorageRepository.loadProject(project.id)!)).toBe('Old');

    confirm.mockResolvedValueOnce(true);
    fireEvent.click(update);
    await screen.findByRole('button', { name: 'Open the diagram' });
    expect(nameOf(ProjectStorageRepository.loadProject(project.id)!)).toBe('New');
  });

  const duringRun = 'Changes you make to the diagram now count from the next run.';
  const planned: PlannedArchitecture = {
    status: 'planned', components: ['FastAPI backend'], diagramId: 'plan', plannedBy: 'run-1' };

  it('is there while the run goes on: the diagram is in the project and opens', async () => {
    project.diagrams.ComponentDiagram = [version('run-1', 'FastAPI backend')];
    const store = await renderCard(planned, { status: 'running' });
    expect(region()!.textContent).toContain('In the project as a component diagram.');
    expect(region()!.textContent).toContain(duringRun);
    fireEvent.click(screen.getByRole('button', { name: 'Open the diagram' }));
    await waitFor(() => expect(store.getState().workspace.activeDiagram?.id).toBe('plan'));
  });

  it('offers a changed version during the run from what the event carried, and asks first', async () => {
    project.diagrams.ComponentDiagram = [version('run-1', 'Old')];
    confirm.mockResolvedValue(true);
    await renderCard({ ...planned, status: 'updated', plannedBy: 'run-2', replaces: 'run-1' },
      { status: 'running', plannedDiagram: version('run-2', 'New') as never });
    fireEvent.click(screen.getByRole('button', { name: 'Update the diagram' }));
    await screen.findByRole('button', { name: 'Open the diagram' });
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(get).not.toHaveBeenCalled();
    expect(nameOf(ProjectStorageRepository.loadProject(project.id)!)).toBe('New');
  });

  it('on a run that failed, keeps the plan without saying anything was built to it', async () => {
    await renderCard(planned, { status: 'error', plannedDiagram: version('run-1', 'FastAPI backend') as never });
    expect(region()!.textContent).not.toContain(duringRun);
    expect(region()!.textContent).not.toMatch(/built|follow/i);
    fireEvent.click(screen.getByRole('button', { name: 'Add the diagram to the project' }));
    await screen.findByRole('button', { name: 'Open the diagram' });
    expect(get).not.toHaveBeenCalled();
  });

  it('says that planning failed, with nothing to click', async () => {
    await renderCard({ status: 'failed', components: [] });
    expect(region()!.textContent).toContain('went on without a plan');
    expect(region()!.querySelector('button')).toBeNull();
  });
});

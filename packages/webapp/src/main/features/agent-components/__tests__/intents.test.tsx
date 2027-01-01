import React from 'react';
import { act, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react';
import { ToastContainer } from 'react-toastify';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AgentComponentType } from '@besser/wme';

import { ProjectStorageRepository } from '../../../shared/services/storage/ProjectStorageRepository';
import { createDefaultProject, getActiveDiagram } from '../../../shared/types/project';

const mockState = vi.hoisted(() => ({ project: null as any, activeDiagram: null as any }));
vi.mock('../../../app/store/hooks', () => ({
  useAppSelector: (selector: (state: unknown) => unknown) => selector(mockState),
}));
vi.mock('../../../app/store/workspaceSlice', () => ({
  selectActiveDiagram: (s: any) => s.activeDiagram,
  selectProject: (s: any) => s.project,
}));

import { useAgentComponentsStore } from '../hooks/useAgentComponentsStore';
import { IntentsSection } from '../sections/IntentsSection';

const transition = (id: string, intentName: string) => ({
  id,
  type: 'AgentStateTransition',
  source: 's1',
  target: 's2',
  sourceHandle: 'right',
  targetHandle: 'left',
  data: { transitionType: 'predefined', predefined: { predefinedType: 'when_intent_matched', intentName }, points: [] },
});

const seed = () => {
  const project = createDefaultProject('Agent', '', '');
  project.currentDiagramType = 'AgentDiagram';
  const diagram = getActiveDiagram(project, 'AgentDiagram')!;
  diagram.model = {
    ...(diagram.model as any),
    nodes: [],
    edges: [transition('t1', 'Greeting'), transition('t2', 'Goodbye')],
    components: {
      i1: { id: 'i1', type: AgentComponentType.AgentIntent, name: 'Greeting', bodies: [] },
      i2: { id: 'i2', type: AgentComponentType.AgentIntent, name: 'Goodbye', bodies: [] },
    },
  } as any;
  ProjectStorageRepository.saveProject(project);
  mockState.project = project;
  mockState.activeDiagram = diagram;
  return project;
};

const storedEdges = (projectId: string) =>
  (getActiveDiagram(ProjectStorageRepository.loadProject(projectId)!, 'AgentDiagram')!.model as any).edges;

// Live report: renaming an intent on the Components page left every
// "when intent matched" transition pointing at the old name.
describe('intent rename', () => {
  beforeEach(() => localStorage.clear());

  it('renames the intent in the transitions that use it, and only those', () => {
    const project = seed();
    const { result } = renderHook(() => useAgentComponentsStore());
    act(() => result.current.updateComponent('i1', { name: 'Hello' }));

    const edges = storedEdges(project.id);
    expect(edges.find((e: any) => e.id === 't1').data.predefined.intentName).toBe('Hello');
    expect(edges.find((e: any) => e.id === 't2').data.predefined.intentName).toBe('Goodbye');
  });

  it('leaves transitions alone when another intent still has the old name', () => {
    const project = seed();
    const diagram = getActiveDiagram(project, 'AgentDiagram')!;
    (diagram.model as any).components.i3 = { id: 'i3', type: AgentComponentType.AgentIntent, name: 'Greeting', bodies: [] };
    ProjectStorageRepository.saveProject(project);
    const { result } = renderHook(() => useAgentComponentsStore());
    act(() => result.current.updateComponent('i1', { name: 'Hello' }));
    expect(storedEdges(project.id).find((e: any) => e.id === 't1').data.predefined.intentName).toBe('Greeting');
  });
});

// Deleting an intent left its transitions waiting for an intent that no longer exists: the
// backend refuses such a model, and after the last intent the canvas did not even mark them.
describe('intent removal', () => {
  beforeEach(() => localStorage.clear());

  const stored = (projectId: string) =>
    getActiveDiagram(ProjectStorageRepository.loadProject(projectId)!, 'AgentDiagram')!.model as any;
  const seedStates = (extra: Record<string, unknown> = {}) => {
    const project = seed();
    const model = getActiveDiagram(project, 'AgentDiagram')!.model as any;
    model.nodes = ['s1', 's2'].map((id) => ({
      id, type: 'AgentState', position: { x: 0, y: 0 }, width: 100, height: 80, data: { name: id },
    }));
    model.components.i1.bodies = ['b1'];
    model.components.b1 = { id: 'b1', type: AgentComponentType.AgentIntentBody, name: 'hi', owner: 'i1' };
    Object.assign(model.components, extra);
    ProjectStorageRepository.saveProject(project);
    return project;
  };
  const openStore = () => {
    render(<ToastContainer />);
    return renderHook(() => useAgentComponentsStore());
  };

  it('removes the transitions that wait for it, says so, and restores everything with one Undo', async () => {
    const project = seedStates();
    const before = stored(project.id);
    const { result } = openStore();
    act(() => result.current.removeComponent('i1'));

    expect(stored(project.id).edges.map((e: any) => e.id)).toEqual(['t2']);
    expect(Object.keys(stored(project.id).components)).toEqual(['i2']);
    expect(await screen.findByText(/s1 → s2 \(Greeting\)/)).toBeInTheDocument();

    const write = vi.spyOn(ProjectStorageRepository, 'updateDiagram');
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(write).toHaveBeenCalledTimes(1);
    write.mockRestore();
    const after = stored(project.id);
    expect(after.components).toEqual(before.components);
    expect(Object.keys(after.components)).toEqual(Object.keys(before.components));
    // The runtime tries transitions in this order.
    expect(after.edges).toEqual(before.edges);

    // A second click while the notice fades out adds nothing.
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(stored(project.id).edges).toHaveLength(2);
  });

  it('removes the transition of the last intent too', () => {
    const project = seedStates();
    const { result } = openStore();
    act(() => result.current.removeComponent('i1'));
    act(() => result.current.removeComponent('i2'));
    expect(stored(project.id).edges).toEqual([]);
  });

  it('keeps the transitions while another intent has the name', () => {
    const project = seedStates({ i3: { id: 'i3', type: AgentComponentType.AgentIntent, name: 'Greeting', bodies: [] } });
    const { result } = openStore();
    act(() => result.current.removeComponent('i1'));
    expect(stored(project.id).edges.map((e: any) => e.id)).toEqual(['t1', 't2']);
    expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull();
  });

  it('keeps later changes when the removal is undone', async () => {
    const project = seedStates();
    const { result } = openStore();
    act(() => result.current.removeComponent('i1'));
    act(() => result.current.updateComponent('i2', { name: 'Bye' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Undo' }));
    const { components, edges } = stored(project.id);
    expect([components.i1.name, components.i2.name]).toEqual(['Greeting', 'Bye']);
    expect(edges.find((e: any) => e.id === 't2').data.predefined.intentName).toBe('Bye');
  });

  it.each([[0, 1], [1, 0]])('restores the order after two removals, undone as %i then %i', async (first, second) => {
    const project = seedStates();
    const before = stored(project.id);
    const { result } = openStore();
    act(() => result.current.removeComponent('i1'));
    act(() => result.current.removeComponent('i2'));
    await waitFor(() => expect(screen.getAllByRole('button', { name: 'Undo' })).toHaveLength(2));
    const notices = screen.getAllByRole('button', { name: 'Undo' });
    fireEvent.click(notices[first]);
    fireEvent.click(notices[second]);
    const after = stored(project.id);
    expect(after.edges).toEqual(before.edges);
    expect(Object.keys(after.components)).toEqual(Object.keys(before.components));
  });

  it('does not write into another agent diagram', async () => {
    const project = seedStates();
    const { result, rerender } = openStore();
    act(() => result.current.removeComponent('i1'));
    const undo = await screen.findByRole('button', { name: 'Undo' });

    const switched = ProjectStorageRepository.loadProject(project.id)! as any;
    const other = structuredClone(switched.diagrams.AgentDiagram[0]);
    Object.assign(other, { id: 'other' });
    Object.assign(other.model, { edges: [], components: {} });
    switched.diagrams.AgentDiagram.push(other);
    switched.currentDiagramIndices.AgentDiagram = 1;
    ProjectStorageRepository.saveProject(switched);
    Object.assign(mockState, { project: switched, activeDiagram: other });
    rerender();
    fireEvent.click(undo);
    expect(stored(project.id).components).toEqual({});
    expect(stored(project.id).edges).toEqual([]);
  });

  // The canvas would not show an undo of its stored model, and would save over it.
  it('withdraws Undo when the page is left', async () => {
    seedStates();
    const { result, unmount } = openStore();
    act(() => result.current.removeComponent('i1'));
    await screen.findByRole('button', { name: 'Undo' });
    unmount();
    await waitFor(() => {
      // jsdom runs no animations; a toast is gone once its exit animation ends.
      document.querySelectorAll('.Toastify__toast').forEach((notice) => fireEvent.animationEnd(notice));
      expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull();
    });
  });
});

// Live report: Enter in a training-phrase field did nothing; it should add the
// next phrase row and put the cursor in it.
describe('IntentsSection training phrases', () => {
  it('adds and focuses a new phrase row on Enter', () => {
    const bodies: Record<string, any> = { b1: { id: 'b1', type: AgentComponentType.AgentIntentBody, name: 'hi' } };
    const intent = () => ({ id: 'i1', type: AgentComponentType.AgentIntent, name: 'Greeting', bodies: Object.keys(bodies) });
    const store: any = {
      intents: [intent()],
      components: { ...bodies },
      updateComponent: vi.fn(),
      removeComponent: vi.fn(),
      updateTrainingSentence: vi.fn(),
      removeTrainingSentence: vi.fn(),
      addComponent: vi.fn(),
      addTrainingSentence: vi.fn(() => {
        bodies.b2 = { id: 'b2', type: AgentComponentType.AgentIntentBody, name: '' };
        return 'b2';
      }),
    };
    const props = { expandedId: 'i1', toggle: vi.fn(), expand: vi.fn() };
    const { rerender } = render(<IntentsSection store={store} {...props} />);

    fireEvent.keyDown(screen.getByDisplayValue('hi'), { key: 'Enter' });
    expect(store.addTrainingSentence).toHaveBeenCalledWith('i1');

    rerender(<IntentsSection store={{ ...store, intents: [intent()], components: { ...bodies } }} {...props} />);
    const inputs = screen.getAllByPlaceholderText(/./).filter((el) => el.tagName === 'INPUT' && !el.id);
    expect(document.activeElement).toBe(inputs[inputs.length - 1]);
  });
});

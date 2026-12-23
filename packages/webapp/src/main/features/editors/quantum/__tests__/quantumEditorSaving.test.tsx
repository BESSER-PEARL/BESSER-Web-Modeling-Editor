/* @vitest-environment jsdom */
import React from 'react';
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/** One stored project with a quantum circuit; `useProject` gives its active diagram, as the store does after a save. */
const stored = vi.hoisted(() => ({ project: null as any, saves: 0, latest: 'p1', rerender: () => {} }));

vi.mock('../../../../shared/services/analytics/events', () => ({ track: vi.fn(), trackFailure: vi.fn() }));
vi.mock('../../../../shared/traceability/traceStore', () => ({ recordDiagramUpdate: vi.fn() }));
vi.mock('../../../../shared/services/storage/ProjectStorageRepository', () => ({
  ProjectStorageRepository: {
    loadProject: () => structuredClone(stored.project),
    getCurrentProject: () => structuredClone(stored.project),
    getLatestProjectId: () => stored.latest,
    updateDiagram: (_id: string, type: string, diagram: unknown, index?: number) => {
      stored.saves += 1;
      stored.project.diagrams[type][index ?? stored.project.currentDiagramIndices[type]] = structuredClone(diagram);
      queueMicrotask(() => stored.rerender());
      return true;
    },
  },
}));
vi.mock('../../../../app/hooks/useProject', async () => {
  const { useReducer } = await import('react');
  return {
    useProject: () => {
      const [, rerender] = useReducer((n: number) => n + 1, 0);
      stored.rerender = rerender;
      const { diagrams, currentDiagramIndices } = stored.project;
      return { currentProject: stored.project, currentDiagram: diagrams.QuantumCircuitDiagram[currentDiagramIndices.QuantumCircuitDiagram] };
    },
  };
});

import { QuantumEditorComponent } from '../QuantumEditorComponent';

const circuits = () => stored.project.diagrams.QuantumCircuitDiagram;
const wires = (container: HTMLElement) => container.querySelectorAll('button[aria-label*="q"][title]').length;
const wait = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });

const addQubit = (container: HTMLElement) =>
  fireEvent.click([...container.querySelectorAll('button')].find((button) => button.className.includes('border-dashed'))!);

/** Puts the first gate of the palette in column 0 of a wire (the grid starts at 50, a cell is 40 high). */
const place = (container: HTMLElement, wire: number) => {
  fireEvent.click(container.querySelector('button[aria-pressed]')!);
  const grid = container.querySelector('.cursor-crosshair') as HTMLElement;
  grid.getBoundingClientRect = () => ({ left: 0, top: 0, width: 800, height: 400 }) as DOMRect;
  fireEvent.click(grid, { clientX: 70, clientY: 70 + 40 * wire });
};

beforeEach(() => {
  vi.useFakeTimers();
  stored.saves = 0;
  stored.latest = 'p1';
  stored.project = {
    id: 'p1',
    currentDiagramIndices: { QuantumCircuitDiagram: 0 },
    diagrams: {
      QuantumCircuitDiagram: ['a', 'b'].map((id) => ({ id, title: id, model: { cols: [['H', 'X']], gates: [], gateMetadata: {}, initialStates: ['|1⟩', '|0⟩'] } })),
    },
  };
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('saving in the quantum editor', () => {
  // Gate ids are new on every load, so the editor took its own save for a change from outside, loaded it and saved
  // again, once a second; an added wire was gone after the first save, and undo went through the reloads.
  it('saves an added wire once, keeps it and can undo it', async () => {
    const { container } = render(<QuantumEditorComponent />);
    const before = wires(container);
    addQubit(container);
    await wait(5000);

    expect(stored.saves).toBe(1);
    expect(circuits()[0].model.qubitCount).toBe(3);
    expect(wires(container)).toBe(before + 1);

    fireEvent.keyDown(window, { key: 'z', ctrlKey: true });
    await wait(5000);
    expect(wires(container)).toBe(before);
    expect(circuits()[0].model.qubitCount).toBe(2);
  });

  it('places a gate on an added wire and keeps the initial states', async () => {
    const { container } = render(<QuantumEditorComponent />);
    addQubit(container);
    place(container, 2);
    await wait(2000);
    expect(circuits()[0].model.cols).toEqual([['H', 'X', 'Measure']]);
    expect(circuits()[0].model.initialStates).toEqual(['|1⟩', '|0⟩', '|0⟩']);
  });

  // The wire a gate adds has no initial state yet and storage fills it in: the editor took its own save for a
  // change from outside, and the reload emptied the undo history.
  it('can undo a gate placed below the last wire after it was saved', async () => {
    const { container } = render(<QuantumEditorComponent />);
    const before = wires(container);
    place(container, 2);
    await wait(2000);
    expect(circuits()[0].model.cols).toEqual([['H', 'X', 'Measure']]);

    fireEvent.keyDown(window, { key: 'z', ctrlKey: true });
    await wait(2000);
    expect(circuits()[0].model.cols).toEqual([['H', 'X']]);
    expect(wires(container)).toBe(before);
    expect(stored.saves).toBe(2);
  });

  it('does not save a circuit nobody changed', async () => {
    render(<QuantumEditorComponent />);
    await wait(65000);
    expect(stored.saves).toBe(0);
  });

  it('shows a circuit that something else stored', async () => {
    const { container } = render(<QuantumEditorComponent />);
    const before = wires(container);
    circuits()[0] = { ...circuits()[0], model: { cols: [['H', 1, 1, 'X']], gates: [] } };
    await act(async () => stored.rerender());
    expect(wires(container)).toBe(before + 2);
    await wait(5000);
    expect(stored.saves).toBe(0);
  });
});

describe('leaving the quantum editor', () => {
  // The save waits a second for more changes, and leaving before that dropped it.
  it('saves a gate placed just before', () => {
    const { container, unmount } = render(<QuantumEditorComponent />);
    addQubit(container);
    place(container, 2);
    unmount();
    expect(circuits()[0].model.cols).toEqual([['H', 'X', 'Measure']]);
  });

  it('saves to its own circuit when another one was opened', () => {
    const { container, unmount } = render(<QuantumEditorComponent />);
    const other = structuredClone(circuits()[1]);
    addQubit(container);
    place(container, 2);
    stored.project.currentDiagramIndices.QuantumCircuitDiagram = 1;
    unmount();
    expect(circuits()[0].model.cols).toEqual([['H', 'X', 'Measure']]);
    expect(circuits()[1]).toEqual(other);
  });

  it.each([
    ['another project was opened', () => { stored.latest = 'p2'; }],
    ['the circuit was deleted', () => { circuits().shift(); }],
  ])('saves nothing when %s', (_name, change) => {
    const { container, unmount } = render(<QuantumEditorComponent />);
    addQubit(container);
    change();
    unmount();
    expect(stored.saves).toBe(0);
  });
});

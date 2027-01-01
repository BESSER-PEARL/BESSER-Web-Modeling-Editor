/**
 * The palette held ten commands and no element of the model: a class or an
 * attribute of a large diagram had to be found by eye, and one of another
 * diagram by opening each.
 */
import React from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { Provider } from 'react-redux';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { BesserEditor } from '@besser/wme';

import i18n from '../../../shared/i18n';
import { store } from '../../store/store';
import { loadProjectThunk } from '../../store/workspaceSlice';
import { WorkspaceShell } from '../WorkspaceShell';
import { BesserEditorProvider } from '../../../features/editors';
import { markDiagramShown } from '../../../features/editors/uml/besser-editor-context';
import { ProjectStorageRepository } from '../../../shared/services/storage/ProjectStorageRepository';
import { createDefaultProject, type BesserProject } from '../../../shared/types/project';
import { consumeElementFocusRequest } from '../../../shared/utils/elementFocusSignal';
import lstmModel from '../../../templates/pattern/nn/lstm_nn.json';
import { CommandPalette } from '../../../shared/components/command-palette/CommandPalette';
import { buildElementActions } from '../../../shared/components/command-palette/elementActions';

// jsdom has no layout, so no scrollIntoView.
Element.prototype.scrollIntoView = vi.fn();

beforeAll(() => {
  if (!('ResizeObserver' in window)) {
    (window as unknown as { ResizeObserver: unknown }).ResizeObserver = class {
      observe() {}
      unobserve() {}
      disconnect() {}
    };
  }
});

afterEach(cleanup);

const node = (id: string, type: string, data: Record<string, unknown>) => ({
  id,
  type,
  position: { x: 0, y: 0 },
  width: 160,
  height: 100,
  measured: { width: 160, height: 100 },
  data,
});

const model = (type: string, nodes: unknown[]) =>
  ({ version: '4.0.0', id: `m-${type}`, title: type, type, nodes, edges: [], assessments: {} }) as never;

/** Two class diagrams (the first is open) and a state machine. */
const makeProject = (): BesserProject => {
  const project = createDefaultProject('Library', '', '');
  const first = project.diagrams.ClassDiagram[0];
  Object.assign(first, {
    title: 'Catalogue',
    model: model('ClassDiagram', [
      node('c-book', 'class', {
        name: 'Book',
        attributes: [{ id: 'a-title', name: 'title', attributeType: 'str' }],
        methods: [{ id: 'm-borrow', name: 'borrow' }],
      }),
      node('c-genre', 'class', {
        name: 'Genre',
        stereotype: 'Enumeration',
        attributes: [{ id: 'l-poetry', name: 'POETRY' }],
        methods: [],
      }),
    ]),
  });
  project.diagrams.ClassDiagram.push({
    ...first,
    id: 'second-class-diagram',
    title: 'Staff',
    model: model('ClassDiagram', [
      node('c-librarian', 'class', {
        name: 'Librarian',
        attributes: [{ id: 'a-badge', name: 'badge', attributeType: 'str' }],
        methods: [],
      }),
    ]),
  });
  Object.assign(project.diagrams.StateMachineDiagram[0], {
    title: 'Loan',
    model: model('StateMachineDiagram', [
      node('s-initial', 'StateInitialNode', { name: '' }),
      node('s-overdue', 'State', { name: 'Overdue' }),
    ]),
  });
  return project;
};

const makeNeuralNetworkProject = (): BesserProject => {
  const project = makeProject();
  Object.assign(project.diagrams.NNDiagram[0], { title: 'Sentiment', model: lstmModel });
  return project;
};

const build = (project: BesserProject, perspectives?: BesserProject['settings']['perspectives']) =>
  buildElementActions(project, { language: 'en', t: i18n.t, perspectives, onOpenElement: () => {} });

describe('buildElementActions', () => {
  it('lists nodes, attributes, methods and literals with their kind, owner and diagram', () => {
    expect(build(makeProject()).map((action) => [action.label, action.detail])).toEqual([
      ['Book', 'Class · Catalogue'],
      ['title', 'Attribute · Book · Catalogue'],
      ['borrow', 'Method · Book · Catalogue'],
      ['Genre', 'Enumeration · Catalogue'],
      ['POETRY', 'Literal · Genre · Catalogue'],
      ['Librarian', 'Class · Staff'],
      ['badge', 'Attribute · Librarian · Staff'],
      ['Overdue', 'State · Loan'],
    ]);
  });

  // A layer keeps its settings as an object under `attributes`, which was read
  // as a list of rows: "TypeError: object is not iterable".
  it('lists the layers of a neural network, without their settings', () => {
    const found = build(makeNeuralNetworkProject()).filter((action) => action.detail?.endsWith('Sentiment'));
    expect(found.map((action) => action.label)).toEqual(lstmModel.nodes.map((layer) => layer.data.name));
  });

  it('leaves out the diagram types hidden from the project', () => {
    const labels = build(makeProject(), { StateMachineDiagram: false } as never).map((action) => action.label);
    expect(labels).toContain('Book');
    expect(labels).not.toContain('Overdue');
  });
});

describe('CommandPalette with elements', () => {
  const type = (text: string) => fireEvent.change(screen.getByRole('combobox'), { target: { value: text } });

  it('lists elements only once something is typed', () => {
    render(<CommandPalette open onOpenChange={() => {}} actions={build(makeProject())} />);
    expect(screen.queryAllByRole('option')).toHaveLength(0);
    type('badge');
    expect(screen.getAllByRole('option')).toHaveLength(1);
    expect(screen.getByRole('option')).toHaveTextContent('Attribute · Librarian · Staff');
  });

  it('puts the exact name first, caps the list and says how many are left out', () => {
    const project = makeProject();
    const names = [...Array.from({ length: 60 }, (_, i) => `MyOrder${i}`), 'OrderLine', 'Order'];
    project.diagrams.ClassDiagram = [
      {
        ...project.diagrams.ClassDiagram[0],
        model: model('ClassDiagram', names.map((name) => node(name, 'class', { name, attributes: [], methods: [] }))),
      },
    ];
    render(<CommandPalette open onOpenChange={() => {}} actions={build(project)} />);
    type('order');
    const options = screen.getAllByRole('option');
    expect(options).toHaveLength(50);
    expect(options[0]).toHaveTextContent(/^OrderClass/);
    expect(options[1]).toHaveTextContent(/^OrderLine/);
    expect(screen.getByRole('status')).toHaveTextContent('12');
  });
});

describe('opening an element from the workspace', () => {
  let pathname = '';
  const Path = () => {
    pathname = useLocation().pathname;
    return null;
  };
  const editor = {
    getNodes: () => (makeProject().diagrams.ClassDiagram[0].model as { nodes: unknown[] }).nodes,
    getEdges: () => [],
    select: vi.fn(),
    scrollToElement: vi.fn(() => Promise.resolve(true)),
  };

  const open = (path = '/') =>
    render(
      <Provider store={store}>
        <BesserEditorProvider value={{ editor: editor as unknown as BesserEditor, setEditor: () => {} }}>
          <MemoryRouter initialEntries={[path]}>
            <Path />
            <WorkspaceShell
              onOpenProjectHub={vi.fn()}
              onOpenTemplateDialog={vi.fn()}
              onExportProject={vi.fn()}
              onGenerate={vi.fn()}
              onQualityCheck={vi.fn()}
              generatorMode="class"
            >
              <div />
            </WorkspaceShell>
          </MemoryRouter>
        </BesserEditorProvider>
      </Provider>,
    );

  const pick = async (text: string) => {
    fireEvent.keyDown(window, { key: 'k', ctrlKey: true });
    const input = await screen.findByRole('combobox', { name: /search commands/i });
    fireEvent.change(input, { target: { value: text } });
    await act(async () => {
      fireEvent.click(screen.getByRole('option'));
      await new Promise((resolve) => setTimeout(resolve, 100));
    });
  };

  const shown = () => {
    const { activeDiagramType, activeDiagramIndex } = store.getState().workspace;
    return [activeDiagramType, activeDiagramIndex];
  };

  beforeEach(async () => {
    consumeElementFocusRequest();
    editor.select.mockClear();
    const project = makeProject();
    ProjectStorageRepository.saveProject(project);
    await act(async () => {
      await store.dispatch(loadProjectThunk(project.id)).unwrap();
    });
    markDiagramShown(editor as unknown as BesserEditor, project.diagrams.ClassDiagram[0].id);
  });

  it('selects an attribute of the open diagram without reloading it', async () => {
    open();
    await pick('title');
    expect(editor.select).toHaveBeenCalledWith(['a-title']);
    expect(shown()).toEqual(['ClassDiagram', 0]);
    expect(consumeElementFocusRequest()).toBeNull();
  });

  // The exception was thrown while the shell rendered, which took the whole app down.
  it('opens in a project with a neural network, whichever diagram is shown', async () => {
    const project = makeNeuralNetworkProject();
    ProjectStorageRepository.saveProject(project);
    await act(async () => {
      await store.dispatch(loadProjectThunk(project.id)).unwrap();
    });
    open();
    await pick('lstm');
    await waitFor(() => expect(shown()).toEqual(['NNDiagram', 0]));
    expect(consumeElementFocusRequest()).toBe(lstmModel.nodes[0].id);
  });

  it('opens the second diagram of the type for an attribute that is on it', async () => {
    open();
    await pick('badge');
    await waitFor(() => expect(shown()).toEqual(['ClassDiagram', 1]));
    expect(editor.select).not.toHaveBeenCalled();
    expect(consumeElementFocusRequest()).toBe('a-badge');
  });

  it('leaves another page for the canvas, on a diagram of another type', async () => {
    open('/project-settings');
    await pick('Overdue');
    await waitFor(() => expect(shown()).toEqual(['StateMachineDiagram', 0]));
    expect(pathname).toBe('/');
    expect(consumeElementFocusRequest()).toBe('s-overdue');
  });

  it('drops the request when the diagram cannot be opened', async () => {
    open();
    const failing = vi.spyOn(ProjectStorageRepository, 'switchDiagramType').mockReturnValue(null as never);
    await pick('Overdue');
    expect(failing).toHaveBeenCalled();
    failing.mockRestore();
    expect(shown()).toEqual(['ClassDiagram', 0]);
    expect(consumeElementFocusRequest()).toBeNull();
  });
});

/**
 * Web Application from the Generate menu with classes but no screens, the obvious order for a new user: the dialog
 * said the empty GUI "will be skipped" and offered Generate, which then only failed with "GUI diagram is empty".
 */
import React from 'react';
import { MemoryRouter } from 'react-router-dom';
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor, within } from '@testing-library/react';
import { toast } from 'react-toastify';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { createDefaultProject, getActiveDiagram, type BesserProject } from '../../../shared/types/project';
import { ProjectStorageRepository } from '../../../shared/services/storage/ProjectStorageRepository';
import { generateFromProject } from '../../../shared/api/generation';
import { setOpenGuiPagesReader } from '../../../shared/services/openGuiPages';
import { loadPageTools } from '../../editors';
import { GeneratorConfigDialogs } from '../dialogs/GeneratorConfigDialogs';
import { useGeneratorExecution } from '../useGeneratorExecution';

const project = vi.hoisted(() => ({ current: null as unknown }));
const dispatch = vi.hoisted(() => vi.fn(() => ({ unwrap: () => Promise.resolve() })));
const switchDiagramType = vi.hoisted(() => vi.fn());

vi.mock('react-toastify', () => ({ toast: { error: vi.fn(), info: vi.fn(), success: vi.fn(), warning: vi.fn(), warn: vi.fn() } }));
vi.mock('../../../app/store/hooks', () => ({ useAppDispatch: () => dispatch, useAppSelector: vi.fn() }));
vi.mock('../../../app/store/workspaceSlice', () => ({ switchDiagramTypeThunk: switchDiagramType, refreshApplicationViewThunk: vi.fn() }));
vi.mock('../../../app/hooks/useProject', () => ({ useProject: () => ({ currentProject: project.current }) }));
vi.mock('../hooks/useDeployLocally', () => ({ useDeployLocally: () => vi.fn() }));
vi.mock('../../../shared/services/file-download/useFileDownload', () => ({ useFileDownload: () => vi.fn() }));
vi.mock('../../../shared/services/githubStarPrompt', () => ({ promptForGitHubStarOnce: vi.fn() }));
vi.mock('../../../shared/services/validation/validateDiagram', () => ({
  validateDiagram: vi.fn().mockResolvedValue({ isValid: true, errors: [], warnings: [] }),
}));
vi.mock('../../../shared/api/generation', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../shared/api/generation')>()),
  generateFromProject: vi.fn(),
}));

const node = (id: string, name: string, stereotype: string | null = null) => ({
  id, type: 'class', position: { x: 0, y: 0 }, width: 160, height: 100, data: {
    name, stereotype, attributes: [{ id: `${id}.name`, name: 'name', attributeType: 'str' }], methods: [],
  },
});
const classModel = (nodes: unknown[]) => ({ version: '4.0.0', id: 'cd', title: 'Class Diagram', type: 'ClassDiagram', nodes, edges: [], assessments: {} });
const guiModel = (components: unknown[]) => ({ pages: [{ id: 'p', name: 'Home', frames: [{ component: { type: 'wrapper', components } }] }], styles: [] });

function openDialog({ nodes = [] as unknown[], components = [] as unknown[], modelNames = undefined as unknown } = {}): BesserProject {
  const created = createDefaultProject('Shop', '', 'Ada');
  created.settings = { ...created.settings, traceabilityEnabled: false };
  created.diagrams.ClassDiagram[0].model = classModel(nodes) as never;
  created.diagrams.GUINoCodeDiagram[0].model = { ...guiModel(components), ...(modelNames ? { modelNames } : {}) } as never;
  ProjectStorageRepository.saveProject(created);
  project.current = created;

  const Harness = () => {
    const { configState, isGenerating } = useGeneratorExecution(undefined);
    return (
      <>
        <button onClick={() => configState.setConfigDialog('web_app_checklist')}>open</button>
        <GeneratorConfigDialogs {...configState} isGenerating={isGenerating} isLocalEnvironment={false} />
      </>
    );
  };
  render(<MemoryRouter><Harness /></MemoryRouter>);
  fireEvent.click(screen.getByText('open'));
  return created;
}

/** Stands in for the mounted GUI editor: stores one page with content, as its auto-generation does. */
const autoGenerate = vi.fn((stored: BesserProject) => {
  ProjectStorageRepository.updateDiagram(stored.id, 'GUINoCodeDiagram', {
    ...getActiveDiagram(stored, 'GUINoCodeDiagram')!, model: guiModel([{ tagName: 'nav' }]) as never,
  });
  window.dispatchEvent(new CustomEvent('wme:assistant-auto-generate-gui-done', { detail: { ok: true } }));
});
/** What the page editor was asked for. */
let requested: unknown[] = [];
const onAutoGenerate = (event: Event) => {
  requested.push((event as CustomEvent).detail);
  autoGenerate(project.current as BesserProject);
};
const onFlush = () => window.dispatchEvent(new CustomEvent('wme:flush-gui-for-generation-done', { detail: { ok: true } }));

// The app loads them when a project opens
beforeAll(async () => { await loadPageTools(); });
beforeEach(() => {
  vi.clearAllMocks();
  requested = [];
  vi.mocked(generateFromProject).mockResolvedValue({ blob: new Blob(['zip']), headers: new Headers() } as never);
  (window as any).__WME_GUI_EDITOR_READY__ = true;
  window.addEventListener('wme:assistant-auto-generate-gui', onAutoGenerate);
  window.addEventListener('wme:flush-gui-for-generation', onFlush);
});
afterEach(() => {
  cleanup();
  window.removeEventListener('wme:assistant-auto-generate-gui', onAutoGenerate);
  window.removeEventListener('wme:flush-gui-for-generation', onFlush);
  delete (window as any).__WME_GUI_EDITOR_READY__;
});

describe('Web Application checklist', () => {
  it('creates the screens from the classes, then generates', async () => {
    openDialog({ nodes: [node('c1', 'Cake')] });
    const dialog = screen.getByRole('dialog');
    expect(dialog).not.toHaveTextContent('will be skipped');
    expect(dialog).toHaveTextContent('An overview and pages for your classes will be created');

    fireEvent.click(within(dialog).getByRole('button', { name: 'Create screens and generate' }));

    await waitFor(() => expect(generateFromProject).toHaveBeenCalledTimes(1));
    expect(autoGenerate).toHaveBeenCalledTimes(1);
    expect(switchDiagramType).toHaveBeenCalledWith({ diagramType: 'GUINoCodeDiagram' });
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('waits, longer than for an editor that does not answer, while the user is asked which version of the pages stays', async () => {
    window.removeEventListener('wme:flush-gui-for-generation', onFlush);
    const asks = (event: Event) => { (event as CustomEvent).detail.waitFor = new Promise(() => {}); };
    window.addEventListener('wme:flush-gui-for-generation', asks);
    vi.useFakeTimers();
    try {
      openDialog({ nodes: [node('c1', 'Cake')] });
      fireEvent.click(screen.getByRole('button', { name: 'Create screens and generate' }));
      await vi.advanceTimersByTimeAsync(60_000);
      expect(autoGenerate).not.toHaveBeenCalled();
      expect(generateFromProject).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
      window.removeEventListener('wme:flush-gui-for-generation', asks);
    }
    onFlush(); // the user has chosen
    await waitFor(() => expect(generateFromProject).toHaveBeenCalledTimes(1));
  });

  it('warns of nothing when nothing is wrong, and starts on the button that goes on', () => {
    openDialog({ nodes: [node('c1', 'Cake')] });
    const dialog = screen.getByRole('dialog');
    expect(dialog.querySelectorAll('[class*="warning"], [class*="destructive"]')).toHaveLength(0);
    expect(dialog).not.toHaveTextContent('change the references');
    expect(screen.getByRole('button', { name: 'Create screens and generate' })).toHaveFocus();
  });

  it('starts on the way to the class editor when there is nothing to generate', () => {
    openDialog();
    expect(screen.getByRole('button', { name: 'Open the class editor' })).toHaveFocus();
  });

  it('says where to change the diagrams only in a project that has several', () => {
    const created = createDefaultProject('Shop', '', 'Ada');
    created.diagrams.ClassDiagram.push({ ...created.diagrams.ClassDiagram[0], id: 'second' });
    ProjectStorageRepository.saveProject(created);
    project.current = created;
    const { result } = renderHook(() => useGeneratorExecution(undefined), { wrapper: MemoryRouter });
    expect(result.current.configState.webAppChecklist?.hasOtherDiagrams).toBe(true);
  });

  it('checks the pages as the open page editor has them, and stores nothing', async () => {
    // The page editor follows a renamed attribute; what is stored has the former name until the next edit. Storing
    // here put the pages of a tab that was behind, or of an editor that held none, over the stored ones.
    const table = (field: string) => ({ type: 'table', attributes: { 'chart-title': 'Cakes', 'data-source': 'c1', columns: [{ field, label: field }] } });
    const created = createDefaultProject('Shop', '', 'Ada');
    created.diagrams.ClassDiagram[0].model = classModel([node('c1', 'Cake')]) as never;
    created.diagrams.GUINoCodeDiagram[0].model = guiModel([table('name')]) as never;
    ProjectStorageRepository.saveProject(created);
    project.current = created;
    const open = { diagramId: created.diagrams.GUINoCodeDiagram[0].id, pages: guiModel([table('price')]).pages };
    setOpenGuiPagesReader(() => open);
    const saved = vi.fn();
    window.addEventListener('wme:flush-gui-for-generation', saved);
    const { result } = renderHook(() => useGeneratorExecution(undefined), { wrapper: MemoryRouter });
    const problems = () => result.current.configState.webAppChecklist!.guiDiagram.problems;

    await act(() => result.current.handleGenerateRequest('web_app'));
    expect(result.current.configState.configDialog).toBe('web_app_checklist');
    expect(problems()).toEqual(['Page Home: "Cakes" uses the field "price", which no longer exists.']);

    // The editor of another diagram says nothing about this one
    open.diagramId = 'another';
    act(() => result.current.configState.setConfigDialog('none'));
    await act(() => result.current.handleGenerateRequest('web_app'));
    expect(problems()).toEqual([]);

    window.removeEventListener('wme:flush-gui-for-generation', saved);
    setOpenGuiPagesReader(null);
    expect(saved).not.toHaveBeenCalled();
  });

  it('says what the class diagram got that no page shows', () => {
    const books = { type: 'table', attributes: { id: 't', 'data-source': 'b', columns: [{ field: 'title', fieldId: 'b.title', label: 'Title', columnType: 'field' }] } };
    const modelNames = { names: { b: 'Book', 'b.name': 'Book.name' }, news: ['b.name'] };
    openDialog({ nodes: [node('b', 'Book')], components: [books], modelNames });
    expect(screen.getByText('Book has a new attribute, "name".')).toBeInTheDocument();
  });

  it('waits for the screens of a large model, which take longer than half a minute', async () => {
    vi.useFakeTimers();
    try {
      const created = openDialog({ nodes: [node('c1', 'Cake')] });
      autoGenerate.mockImplementationOnce(() => { setTimeout(() => autoGenerate(created), 90_000); });
      fireEvent.click(screen.getByRole('button', { name: 'Create screens and generate' }));

      await act(() => vi.advanceTimersByTimeAsync(60_000));
      expect(toast.error).not.toHaveBeenCalled();
      expect(screen.getByRole('button', { name: 'Generating…' })).toBeDisabled();

      await act(() => vi.advanceTimersByTimeAsync(31_000));
      expect(generateFromProject).toHaveBeenCalledTimes(1);
      expect(toast.error).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it('does not replace a page that got content after the dialog was opened', async () => {
    const created = openDialog({ nodes: [node('c1', 'Cake')] });
    ProjectStorageRepository.updateDiagram(created.id, 'GUINoCodeDiagram', {
      ...created.diagrams.GUINoCodeDiagram[0], model: guiModel([{ tagName: 'h1' }]) as never,
    });

    fireEvent.click(screen.getByRole('button', { name: 'Create screens and generate' }));

    await waitFor(() => expect(generateFromProject).toHaveBeenCalledTimes(1));
    expect(autoGenerate).not.toHaveBeenCalled();
  });

  it.each([
    ['no classes', []],
    ['only an enumeration, which gets no page', [node('e1', 'Size', 'Enumeration')]],
  ])('sends the user to the class editor when there are no screens and %s', async (_case, nodes) => {
    openDialog({ nodes });
    // The one way on, not an outline beside a filled button that does nothing.
    expect(screen.queryByRole('button', { name: 'Generate' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Open the class editor' })).toHaveClass('bg-brand');

    fireEvent.click(screen.getByRole('button', { name: 'Open the class editor' }));

    await waitFor(() => expect(switchDiagramType).toHaveBeenCalledWith({ diagramType: 'ClassDiagram' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('generates existing screens as before, also without classes', async () => {
    openDialog({ components: [{ tagName: 'h1' }] });
    fireEvent.click(screen.getByRole('button', { name: 'Generate' }));
    await waitFor(() => expect(generateFromProject).toHaveBeenCalledTimes(1));
    expect(autoGenerate).not.toHaveBeenCalled();
  });

  const table = (classId: string) => ({ type: 'table', attributes: { 'data-source': classId } });

  it('offers a page for a class that has none, and adds it before generating', async () => {
    openDialog({ nodes: [node('c1', 'Cake'), node('c2', 'Class1')], components: [table('c1')] });
    expect(screen.getByRole('checkbox', { name: 'Add a page for Class1' })).toBeChecked();
    expect(screen.getByRole('dialog')).toHaveTextContent('The menu that lists your pages gets a link to it; if no page has a menu or a row of links, each page gets a menu at the top, except an empty page or one laid out in columns.');

    fireEvent.click(screen.getByRole('button', { name: 'Generate' }));

    await waitFor(() => expect(generateFromProject).toHaveBeenCalledTimes(1));
    expect(requested).toEqual([{ onlyMissing: true }]);
  });

  it('generates the pages there are when the user does not want more', async () => {
    openDialog({ nodes: [node('c1', 'Cake'), node('c2', 'Class1')], components: [table('c1')] });
    fireEvent.click(screen.getByRole('checkbox', { name: 'Add a page for Class1' }));
    fireEvent.click(screen.getByRole('button', { name: 'Generate' }));
    await waitFor(() => expect(generateFromProject).toHaveBeenCalledTimes(1));
    expect(autoGenerate).not.toHaveBeenCalled();
  });

  it('only offers pages for a GUI that shows no records, and names the first few classes', () => {
    openDialog({ nodes: ['A', 'B', 'C', 'D', 'E', 'F'].map((name) => node(name, name)), components: [{ tagName: 'h1' }] });
    expect(screen.getByRole('checkbox', { name: 'Add pages for A, B, C, D +2' })).not.toBeChecked();
  });

  it('offers no page when each class has one', () => {
    openDialog({ nodes: [node('c1', 'Cake')], components: [table('c1')] });
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
  });

  it('says so when the user leaves the page editor before its screens are created, and generates nothing', async () => {
    openDialog({ nodes: [node('c1', 'Cake')] });
    delete (window as any).__WME_GUI_EDITOR_READY__; // it never opens: the project shows another diagram
    fireEvent.click(screen.getByRole('button', { name: 'Create screens and generate' }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledTimes(1));
    expect(vi.mocked(toast.error).mock.calls[0][0]).toMatch(/^You left the page editor before the screens were created/);
    expect(generateFromProject).not.toHaveBeenCalled();
  });

  it('does not count the empty agent diagram of a new project as available', () => {
    openDialog({ nodes: [node('c1', 'Cake')] });
    expect(screen.getByRole('dialog')).toHaveTextContent('No Agent Diagrams in project');
  });
});

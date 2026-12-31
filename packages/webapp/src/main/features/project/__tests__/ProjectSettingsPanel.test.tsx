import React from 'react';
import { render, screen, fireEvent, within } from '@testing-library/react';
import { vi, describe, it, expect, beforeEach } from 'vitest';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import { UMLDiagramType } from '@besser/wme';
import { ProjectSettingsPanel } from '../ProjectSettingsPanel';
import { workspaceReducer } from '../../../app/store/workspaceSlice';
import { errorReducer } from '../../../app/store/errorManagementSlice';
import { createDefaultProject, BesserProject } from '../../../shared/types/project';
import { perspectivesFromDiagramList } from '../../../shared/perspectives';
import * as reverse from '../../../shared/api/reverse';

// ── Mocks ────────────────────────────────────────────────────────────────

const mockUpdateProject = vi.fn();
const mockExportProject = vi.fn();

vi.mock('../../../app/hooks/useProject', () => ({
  useProject: vi.fn(),
}));

vi.mock('@besser/wme', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@besser/wme')>();
  return {
    ...actual,
    settingsService: {
      shouldShowInstancedObjects: vi.fn(() => false),
      shouldShowIconView: vi.fn(() => false),
      shouldShowAssociationNames: vi.fn(() => false),
      shouldUsePropertiesPanel: vi.fn(() => false),
      getClassNotation: vi.fn(() => 'UML'),
      updateSetting: vi.fn(),
    },
  };
});

vi.mock('../../../shared/services/storage/ProjectStorageRepository', () => ({
  ProjectStorageRepository: {
    withoutNotify: (fn: () => void) => fn(),
    saveProject: vi.fn(),
    getCurrentProject: vi.fn(() => null),
  },
}));

const mockCapture = vi.fn();
vi.mock('../../../shared/services/analytics/lazy-analytics', () => ({
  captureEvent: (...args: unknown[]) => mockCapture(...args),
  getSentry: () => null,
}));

vi.mock('react-toastify', () => ({
  toast: {
    success: vi.fn(),
    error: vi.fn(),
    warning: vi.fn(),
  },
}));

import { useProject } from '../../../app/hooks/useProject';

const mockUseProject = vi.mocked(useProject);

const setupUseProject = (overrides: Partial<ReturnType<typeof useProject>> = {}) => {
  mockUseProject.mockReturnValue({
    currentProject: null,
    currentDiagram: undefined as any,
    currentDiagramType: 'ClassDiagram',
    loading: false,
    error: null,
    createProject: vi.fn(),
    loadProject: vi.fn(),
    switchDiagramType: vi.fn(),
    updateCurrentDiagram: vi.fn(),
    clearProjectError: vi.fn(),
    updateProject: mockUpdateProject,
    getAllProjects: vi.fn(() => []),
    deleteProject: vi.fn(),
    exportProject: mockExportProject,
    ...overrides,
  });
};

const buildStore = (project: BesserProject | null) =>
  configureStore({
    reducer: { workspace: workspaceReducer, errors: errorReducer },
    preloadedState: project
      ? {
          workspace: {
            project,
            activeDiagramType: project.currentDiagramType,
            activeDiagramIndex: project.currentDiagramIndices[project.currentDiagramType] ?? 0,
            activeDiagram: project.diagrams[project.currentDiagramType][0] ?? null,
            editorOptions: { type: UMLDiagramType.ClassDiagram, locale: 'en' as any },
            editorRevision: 0,
            loading: false,
            error: null,
          } as any,
        }
      : undefined,
  });

const renderWithStore = (project: BesserProject | null) => {
  const store = buildStore(project);
  return render(
    <Provider store={store}>
      <ProjectSettingsPanel />
    </Provider>,
  );
};

const createProjectWithContent = (): BesserProject => {
  const project = createDefaultProject('My Project', 'A test project', 'alice');
  project.diagrams.ClassDiagram[0].model = {
    version: '4.0.0' as const,
    id: 'cd-test',
    title: 'Class Diagram',
    type: UMLDiagramType.ClassDiagram,
    nodes: [{ id: 'element-1', type: 'class', position: { x: 0, y: 0 }, width: 100, height: 50, measured: { width: 100, height: 50 }, data: { name: 'User' } } as any],
    edges: [],
    interactive: { elements: {}, relationships: {} },
    assessments: {},
  } as any;
  return project;
};

// ── Tests ────────────────────────────────────────────────────────────────

describe('ProjectSettingsPanel', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('renders loading state', () => {
    setupUseProject({ loading: true });
    renderWithStore(null);
    expect(screen.getByText('Loading project…')).toBeInTheDocument();
  });

  it('renders error state', () => {
    setupUseProject({ error: 'Something went wrong' });
    renderWithStore(null);
    expect(screen.getByText('Something went wrong')).toBeInTheDocument();
  });

  it('renders "no project" state when currentProject is null', () => {
    setupUseProject({ currentProject: null });
    renderWithStore(null);
    expect(screen.getByText('Open or create a project to edit settings.')).toBeInTheDocument();
  });

  it('renders General, Diagrams, Display, and Modeling Perspectives cards', () => {
    const project = createDefaultProject('Test Project', 'desc', 'owner');
    setupUseProject({ currentProject: project });
    renderWithStore(project);

    expect(screen.getByText('General')).toBeInTheDocument();
    expect(screen.getByText('Diagrams')).toBeInTheDocument();
    expect(screen.getByText('Display')).toBeInTheDocument();
    expect(screen.getByText('Modeling Perspectives')).toBeInTheDocument();
  });

  it('shows the active editor with the sidebar label, not the raw diagram type', () => {
    const project = createDefaultProject('Test', '', 'owner');
    project.currentDiagramType = 'QuantumCircuitDiagram';
    setupUseProject({ currentProject: project });
    renderWithStore(project);

    const label = screen.getByText('Active Editor');
    expect(label.nextElementSibling?.textContent).toBe('Quantum');
  });

  it('labels diagram badges with sidebar names, never raw identifiers', () => {
    const project = createDefaultProject('Test', '', 'owner');
    setupUseProject({ currentProject: project });
    renderWithStore(project);

    for (const raw of ['QuantumCircuit', 'GUINoCode', 'StateMachine', 'NN']) {
      expect(screen.queryByText(raw)).toBeNull();
    }
    expect(screen.getAllByText('Neural Net').length).toBeGreaterThan(0);
  });

  it('renders quick presets row', () => {
    const project = createDefaultProject('Test', '', 'owner');
    setupUseProject({ currentProject: project });
    renderWithStore(project);

    expect(screen.getByText('Quick presets')).toBeInTheDocument();
    expect(screen.getByTestId('perspective-preset-data')).toBeInTheDocument();
    expect(screen.getByTestId('perspective-preset-agent')).toBeInTheDocument();
    expect(screen.getByTestId('perspective-preset-agenticSwarm')).toHaveTextContent('Multi-Agent');
    expect(screen.getByTestId('perspective-preset-agenticSwarm')).toHaveAttribute(
      'title', 'Agentic BPMN, agent, component, and deployment diagrams.',
    );
    expect(screen.getByTestId('perspective-preset-fullApp')).toBeInTheDocument();
    expect(screen.getByTestId('perspective-preset-knowledge')).toBeInTheDocument();
    expect(screen.getByTestId('perspective-preset-quantum')).toBeInTheDocument();
    expect(screen.getByTestId('perspective-preset-all')).toBeInTheDocument();
  });

  it('renders one toggle per supported diagram type', () => {
    const project = createDefaultProject('Test', '', 'owner');
    setupUseProject({ currentProject: project });
    renderWithStore(project);

    expect(screen.getByTestId('perspective-toggle-ClassDiagram')).toBeInTheDocument();
    expect(screen.getByTestId('perspective-toggle-ObjectDiagram')).toBeInTheDocument();
    expect(screen.getByTestId('perspective-toggle-StateMachineDiagram')).toBeInTheDocument();
    expect(screen.getByTestId('perspective-toggle-AgentDiagram')).toBeInTheDocument();
    expect(screen.getByTestId('perspective-toggle-UserDiagram')).toBeInTheDocument();
    expect(screen.getByTestId('perspective-toggle-GUINoCodeDiagram')).toBeInTheDocument();
    expect(screen.getByTestId('perspective-toggle-QuantumCircuitDiagram')).toBeInTheDocument();
    expect(screen.getByTestId('perspective-toggle-KnowledgeGraphDiagram')).toBeInTheDocument();
  });

  it('marks the Knowledge Engineer preset active for class + object + KG', () => {
    const project = createDefaultProject('Test', '', 'owner');
    project.settings.perspectives = perspectivesFromDiagramList([
      'ClassDiagram',
      'ObjectDiagram',
      'KnowledgeGraphDiagram',
    ]);
    setupUseProject({ currentProject: project });
    renderWithStore(project);

    expect(screen.getByTestId('perspective-preset-knowledge')).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByTestId('perspective-preset-data')).toHaveAttribute('aria-pressed', 'false');
  });

  it('marks the "Show All" preset active when every perspective is enabled', () => {
    const project = createDefaultProject('Test', '', 'owner');
    setupUseProject({ currentProject: project });
    renderWithStore(project);

    expect(screen.getByTestId('perspective-preset-all')).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByTestId('perspective-preset-data')).toHaveAttribute('aria-pressed', 'false');
  });

  it('marks the matching preset active when perspectives match a preset', () => {
    const project = createDefaultProject('Test', '', 'owner');
    project.settings.perspectives = perspectivesFromDiagramList(['ClassDiagram', 'ObjectDiagram']);
    setupUseProject({ currentProject: project });
    renderWithStore(project);

    expect(screen.getByTestId('perspective-preset-data')).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByTestId('perspective-preset-all')).toHaveAttribute('aria-pressed', 'false');
  });

  it('disables the only remaining enabled toggle (last-enabled guard)', () => {
    const project = createDefaultProject('Test', '', 'owner');
    project.settings.perspectives = perspectivesFromDiagramList(['ClassDiagram']);
    setupUseProject({ currentProject: project });
    renderWithStore(project);

    const classToggle = screen.getByTestId('perspective-toggle-ClassDiagram') as HTMLInputElement;
    expect(classToggle).toBeDisabled();
    expect(classToggle).toBeChecked();
  });

  it('renders project name in the input field', () => {
    const project = createDefaultProject('My Cool Project', 'desc', 'owner');
    setupUseProject({ currentProject: project });
    renderWithStore(project);

    expect(screen.getByDisplayValue('My Cool Project')).toBeInTheDocument();
  });

  it('calls updateProject when project name is changed', () => {
    const project = createDefaultProject('Old Name', 'desc', 'owner');
    setupUseProject({ currentProject: project });
    renderWithStore(project);

    fireEvent.change(screen.getByDisplayValue('Old Name'), { target: { value: 'New Name' } });
    expect(mockUpdateProject).toHaveBeenCalledWith({ name: 'New Name' });
  });

  it('only shows diagrams with content, filtering empty ones', () => {
    const project = createProjectWithContent();
    setupUseProject({ currentProject: project });
    renderWithStore(project);

    // "Class Diagram" appears both as a perspective label and as the diagram
    // title — assert on the unique count line in the Diagrams card instead.
    expect(screen.getByText('1 diagram with content')).toBeInTheDocument();
    expect(screen.getAllByText('Class Diagram').length).toBeGreaterThanOrEqual(1);
  });

  it('shows "No diagrams with content yet" when all are empty', () => {
    const project = createDefaultProject('Test', '', 'owner');
    setupUseProject({ currentProject: project });
    renderWithStore(project);

    expect(screen.getByText('No diagrams with content yet')).toBeInTheDocument();
  });

  it('shows the Export Project button', () => {
    const project = createDefaultProject('Test', '', 'owner');
    setupUseProject({ currentProject: project });
    renderWithStore(project);
    expect(screen.getByText('Export Project')).toBeInTheDocument();
  });

  it('renders the Icon View toggle initialized from settingsService', async () => {
    const project = createDefaultProject('Test', '', 'owner');
    setupUseProject({ currentProject: project });
    renderWithStore(project);

    const { settingsService } = await import('@besser/wme');
    expect(settingsService.shouldShowIconView).toHaveBeenCalled();
    const toggle = screen.getByTestId('display-toggle-icon-view') as HTMLInputElement;
    expect(toggle).toBeInTheDocument();
    expect(toggle.checked).toBe(false);
  });

  it('persists the Icon View toggle through settingsService.updateSetting', async () => {
    const project = createDefaultProject('Test', '', 'owner');
    setupUseProject({ currentProject: project });
    renderWithStore(project);

    const toggle = screen.getByTestId('display-toggle-icon-view') as HTMLInputElement;
    fireEvent.click(toggle);

    const { settingsService } = await import('@besser/wme');
    expect(settingsService.updateSetting).toHaveBeenCalledWith('showIconView', true);
    expect(toggle.checked).toBe(true);
  });

  it('describes Show Instanced Objects as the Object Diagram palette toggle', () => {
    const project = createDefaultProject('Test', '', 'owner');
    setupUseProject({ currentProject: project });
    renderWithStore(project);

    expect(screen.getByText('Show Instanced Objects')).toBeInTheDocument();
    expect(
      screen.getByText('Show one draggable instance per class in the Object Diagram palette'),
    ).toBeInTheDocument();
  });

  describe('generated parts of an imported database', () => {
    const imported = (generatedWith?: string[]): BesserProject => ({
      ...createProjectWithContent(),
      sourceImport: { source: 'database', kind: 'ddl', dialect: 'mysql', importedAt: '2026-01-01T00:00:00Z', deviations: [], generatedWith },
    });

    it('offers to clear them only once a generator ran', () => {
      setupUseProject({ currentProject: imported([]) });
      renderWithStore(imported([]));
      expect(screen.queryByTestId('clear-generated-parts')).not.toBeInTheDocument();
    });

    it('asks for the imported database alone when cleared', () => {
      const project = imported(['sql', 'django']);
      const call = vi.spyOn(reverse, 'applicationView').mockResolvedValue({ componentDiagram: { nodes: [], edges: [] }, comparison: null } as never);
      setupUseProject({ currentProject: project });
      renderWithStore(project);
      fireEvent.click(screen.getByTestId('clear-generated-parts'));
      expect(call).toHaveBeenCalledTimes(1);
      expect(call.mock.calls[0][0].generated).toEqual([]);
    });
  });

  describe('analytics', () => {
    const changes = () => mockCapture.mock.calls.filter(([event]) => event === 'settings_changed').map(([, props]) => props);

    it('reports a field once per visit, by name and never its value', () => {
      const project = createDefaultProject('Old Name', '', 'owner');
      setupUseProject({ currentProject: project });
      renderWithStore(project);
      const name = screen.getByDisplayValue('Old Name');
      fireEvent.change(name, { target: { value: 'New' } });
      fireEvent.change(name, { target: { value: 'New Name' } });
      expect(changes()).toEqual([{ area: 'project', setting: 'name' }]);
    });

    it('reports a display toggle with its new value', () => {
      const project = createDefaultProject('Test', '', 'owner');
      setupUseProject({ currentProject: project });
      renderWithStore(project);
      fireEvent.click(within(screen.getByText('Show Instanced Objects').closest('label')!).getByRole('checkbox'));
      expect(changes()).toEqual([{ area: 'display', setting: 'showInstancedObjects', value: true }]);
    });
  });
});

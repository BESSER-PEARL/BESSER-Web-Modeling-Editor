import React from 'react';
import { render, screen, fireEvent, within } from '@testing-library/react';
import { vi, describe, it, expect, beforeEach } from 'vitest';
import { UMLDiagramType } from '@besser/wme';
import { WorkspaceSidebar } from '../WorkspaceSidebar';
import { ALL_DIAGRAM_TYPES, createDefaultProject } from '../../../shared/types/project';
import type { BesserProject, SupportedDiagramType } from '../../../shared/types/project';

// ── Helpers ──────────────────────────────────────────────────────────────

/** The sidebar receives counts and perspectives, not the whole project. */
const fromProject = (project: BesserProject | null) => ({
  diagramCounts: Object.fromEntries(
    ALL_DIAGRAM_TYPES.map((type) => [type, project?.diagrams[type]?.length ?? 0]),
  ) as Record<SupportedDiagramType, number>,
  perspectives: project?.settings?.perspectives,
});

/** Build a minimal set of WorkspaceSidebar props with sensible defaults. */
const defaultProps = (overrides: Partial<React.ComponentProps<typeof WorkspaceSidebar>> = {}) => ({
  isDarkTheme: false,
  isSidebarExpanded: true,
  sidebarBaseClass: 'sidebar',
  sidebarTitleClass: 'title',
  sidebarDividerClass: 'divider',
  sidebarToggleClass: 'toggle',
  sidebarToggleTextClass: 'toggle-text',
  locationPath: '/',
  activeUmlType: UMLDiagramType.ClassDiagram,
  activeDiagramType: 'ClassDiagram' as SupportedDiagramType,
  ...fromProject(createDefaultProject('Test', '', 'owner')),
  onSwitchUml: vi.fn(),
  onSwitchDiagramType: vi.fn(),
  onNavigate: vi.fn(),
  onToggleExpanded: vi.fn(),
  ...overrides,
});

// ── Tests ────────────────────────────────────────────────────────────────

describe('WorkspaceSidebar', () => {
  // There are 7 UML items (Class, Object, State, Agent, BPMN, User, Neural Net) + 2 non-UML (GUI, Quantum) + 1 Settings route = 10 nav buttons
  // Plus the collapse/expand toggle button at the bottom.

  it('renders navigation buttons for all diagram types and settings', () => {
    render(<WorkspaceSidebar {...defaultProps()} />);

    // UML items
    expect(screen.getByText('Class')).toBeInTheDocument();
    expect(screen.getByText('Object')).toBeInTheDocument();
    expect(screen.getByText('State')).toBeInTheDocument();
    expect(screen.getByText('Agent')).toBeInTheDocument();
    expect(screen.getByText('BPMN')).toBeInTheDocument();
    expect(screen.getByText('User Profile')).toBeInTheDocument();
    expect(screen.getByText('Neural Net')).toBeInTheDocument();

    // Non-UML items
    expect(screen.getByText('GUI')).toBeInTheDocument();
    expect(screen.getByText('Quantum')).toBeInTheDocument();

    // Route items
    expect(screen.getByText('Settings')).toBeInTheDocument();
  });

  it('places Team Card directly after User Profile and opens its editor', () => {
    const onNavigate = vi.fn();
    render(<WorkspaceSidebar {...defaultProps({ onNavigate })} />);
    const buttons = screen.getAllByRole('button');
    const userIndex = buttons.findIndex((button) => button.getAttribute('aria-label') === 'User Profile');
    expect(buttons[userIndex + 1]).toHaveAccessibleName('Team Card');
    fireEvent.click(buttons[userIndex + 1]);
    expect(onNavigate).toHaveBeenCalledWith('/team-card');
  });

  it('shows the "Editors" title when sidebar is expanded', () => {
    render(<WorkspaceSidebar {...defaultProps({ isSidebarExpanded: true })} />);
    expect(screen.getByText('Editors')).toBeInTheDocument();
  });

  it('hides the "Editors" title when sidebar is collapsed', () => {
    render(<WorkspaceSidebar {...defaultProps({ isSidebarExpanded: false })} />);
    expect(screen.queryByText('Editors')).not.toBeInTheDocument();
  });

  it('hides labels when sidebar is collapsed', () => {
    render(<WorkspaceSidebar {...defaultProps({ isSidebarExpanded: false })} />);

    // Labels should not be visible when collapsed
    expect(screen.queryByText('Class')).not.toBeInTheDocument();
    expect(screen.queryByText('Object')).not.toBeInTheDocument();
    expect(screen.queryByText('Settings')).not.toBeInTheDocument();
  });

  it('shows expanded labels when sidebar is expanded', () => {
    render(<WorkspaceSidebar {...defaultProps({ isSidebarExpanded: true })} />);

    expect(screen.getByText('Class')).toBeInTheDocument();
    expect(screen.getByText('Object')).toBeInTheDocument();
    expect(screen.getByText('State')).toBeInTheDocument();
    expect(screen.getByText('Agent')).toBeInTheDocument();
    expect(screen.getByText('BPMN')).toBeInTheDocument();
    expect(screen.getByText('User Profile')).toBeInTheDocument();
    expect(screen.getByText('Neural Net')).toBeInTheDocument();
    expect(screen.getByText('GUI')).toBeInTheDocument();
    expect(screen.getByText('Quantum')).toBeInTheDocument();
    expect(screen.getByText('Settings')).toBeInTheDocument();
  });

  it('renders Class diagram button with accessible label', () => {
    render(<WorkspaceSidebar {...defaultProps()} />);

    expect(screen.getByRole('button', { name: 'Class' })).toBeInTheDocument();
  });

  it('highlights the active UML diagram button', () => {
    const props = defaultProps({
      locationPath: '/',
      activeUmlType: UMLDiagramType.ClassDiagram,
      activeDiagramType: 'ClassDiagram',
    });
    const { container } = render(<WorkspaceSidebar {...props} />);

    // The active button should have the active styling class (brand-related)
    const classButton = screen.getByText('Class').closest('button')!;
    expect(classButton.className).toContain('bg-brand');
  });

  it('highlights the active non-UML diagram button', () => {
    const props = defaultProps({
      locationPath: '/',
      activeDiagramType: 'GUINoCodeDiagram',
    });
    render(<WorkspaceSidebar {...props} />);

    const guiButton = screen.getByText('GUI').closest('button')!;
    expect(guiButton.className).toContain('bg-brand');
  });

  it('does not highlight non-active diagram buttons', () => {
    const props = defaultProps({
      locationPath: '/',
      activeUmlType: UMLDiagramType.ClassDiagram,
      activeDiagramType: 'ClassDiagram',
    });
    render(<WorkspaceSidebar {...props} />);

    const objectButton = screen.getByText('Object').closest('button')!;
    expect(objectButton.className).not.toContain('bg-brand');
  });

  it('calls onSwitchUml when clicking a UML diagram button', () => {
    const onSwitchUml = vi.fn();
    render(<WorkspaceSidebar {...defaultProps({ onSwitchUml })} />);

    fireEvent.click(screen.getByText('Object').closest('button')!);
    expect(onSwitchUml).toHaveBeenCalledWith(UMLDiagramType.ObjectDiagram);
  });

  it('calls onSwitchDiagramType when clicking a non-UML diagram button', () => {
    const onSwitchDiagramType = vi.fn();
    render(<WorkspaceSidebar {...defaultProps({ onSwitchDiagramType })} />);

    fireEvent.click(screen.getByText('GUI').closest('button')!);
    expect(onSwitchDiagramType).toHaveBeenCalledWith('GUINoCodeDiagram');
  });

  it('calls onNavigate when clicking Settings', () => {
    const onNavigate = vi.fn();
    render(<WorkspaceSidebar {...defaultProps({ onNavigate })} />);

    fireEvent.click(screen.getByText('Settings').closest('button')!);
    expect(onNavigate).toHaveBeenCalledWith('/project-settings');
  });

  it('opens Governance under Team Card and keeps it selected on its page', () => {
    const onNavigate = vi.fn();
    const { rerender } = render(<WorkspaceSidebar {...defaultProps({ onNavigate })} />);
    expect(screen.queryByRole('button', { name: 'Governance' })).not.toBeInTheDocument();

    rerender(
      <WorkspaceSidebar
        {...defaultProps({ activeUmlType: UMLDiagramType.UserDiagram, activeDiagramType: 'UserDiagram', onNavigate })}
      />,
    );
    expect(screen.queryByRole('button', { name: 'Governance' })).not.toBeInTheDocument();
    rerender(<WorkspaceSidebar {...defaultProps({ locationPath: '/team-card', onNavigate })} />);
    expect(screen.getByRole('button', { name: 'Team Card' })).toHaveAttribute('aria-expanded', 'true');
    fireEvent.click(screen.getByRole('button', { name: 'Governance' }));
    expect(onNavigate).toHaveBeenCalledWith('/governance');

    rerender(<WorkspaceSidebar {...defaultProps({ locationPath: '/governance' })} />);
    expect(screen.getByRole('button', { name: 'Governance' })).toHaveAttribute('aria-current', 'page');
  });

  it('calls onToggleExpanded when clicking the collapse/expand button', () => {
    const onToggleExpanded = vi.fn();
    render(<WorkspaceSidebar {...defaultProps({ onToggleExpanded })} />);

    const toggleButton = screen.getByLabelText('Collapse sidebar');
    fireEvent.click(toggleButton);
    expect(onToggleExpanded).toHaveBeenCalledTimes(1);
  });

  it('has correct aria-label on toggle button based on expanded state', () => {
    const { rerender } = render(
      <WorkspaceSidebar {...defaultProps({ isSidebarExpanded: true })} />,
    );
    expect(screen.getByLabelText('Collapse sidebar')).toBeInTheDocument();

    rerender(<WorkspaceSidebar {...defaultProps({ isSidebarExpanded: false })} />);
    expect(screen.getByLabelText('Expand sidebar')).toBeInTheDocument();
  });

  it('shows diagram count in label when project has multiple diagrams of a type', () => {
    const project = createDefaultProject('Test', '', 'owner');
    // Add a second ClassDiagram
    project.diagrams.ClassDiagram.push({
      id: 'second-class',
      title: 'Class Diagram 2',
      lastUpdate: new Date().toISOString(),
      model: {
        version: '3.0.0' as const,
        type: UMLDiagramType.ClassDiagram,
        size: { width: 1400, height: 740 },
        elements: {},
        relationships: {},
        interactive: { elements: {}, relationships: {} },
        assessments: {},
      },
    });

    render(<WorkspaceSidebar {...defaultProps(fromProject(project))} />);

    // 2 ClassDiagrams: accessible name "Class (2)", count shown as its own number
    const button = screen.getByRole('button', { name: 'Class (2)' });
    expect(within(button).getByText('Class')).toBeInTheDocument();
    expect(within(button).getByText('2')).toBeInTheDocument();
  });

  it('renders without project (null)', () => {
    render(<WorkspaceSidebar {...defaultProps(fromProject(null))} />);

    // Should still render all the navigation items
    expect(screen.getByText('Class')).toBeInTheDocument();
    expect(screen.getByText('Settings')).toBeInTheDocument();
  });

  it('hides perspective entries when settings.perspectives flips them off', () => {
    const project = createDefaultProject('Test', '', 'owner');
    project.settings.perspectives.AgentDiagram = false;
    project.settings.perspectives.QuantumCircuitDiagram = false;

    render(<WorkspaceSidebar {...defaultProps(fromProject(project))} />);

    expect(screen.queryByText('Agent')).not.toBeInTheDocument();
    expect(screen.queryByText('Quantum')).not.toBeInTheDocument();
    expect(screen.getByText('Class')).toBeInTheDocument();
  });

  it('wraps the items in a labelled nav and marks only the active item as the current page', () => {
    const { container } = render(<WorkspaceSidebar {...defaultProps()} />);

    expect(screen.getByRole('navigation', { name: 'Editors' })).toBeInTheDocument();
    const current = container.querySelectorAll('[aria-current="page"]');
    expect(current).toHaveLength(1);
    expect(current[0]).toHaveAccessibleName('Class');
  });

  it('keeps collapsed Agent sub-items out of the DOM and the tab order', () => {
    render(<WorkspaceSidebar {...defaultProps({ onTestAgent: vi.fn() })} />);

    // Previously they stayed rendered (max-h-0 opacity-0) and focusable.
    expect(screen.queryByRole('button', { name: 'Components' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Agent Customization' })).toBeNull();
  });

  it('shows the Agent sub-items while the Agent editor is active', () => {
    render(
      <WorkspaceSidebar
        {...defaultProps({ activeUmlType: UMLDiagramType.AgentDiagram, activeDiagramType: 'AgentDiagram' })}
      />,
    );

    expect(screen.getByRole('button', { name: 'Components' })).toBeInTheDocument();
  });

  it('omits the collapse toggle when no toggle handler is given (mobile drawer)', () => {
    render(<WorkspaceSidebar {...defaultProps({ onToggleExpanded: undefined })} />);

    expect(screen.queryByLabelText('Collapse sidebar')).toBeNull();
  });

  it('links to the GitHub repository in a new tab, below Settings', () => {
    render(<WorkspaceSidebar {...defaultProps()} />);

    const nav = screen.getByRole('navigation', { name: 'Editors' });
    const star = within(nav).getByRole('link', { name: 'Star on GH' });
    expect(star).toHaveAttribute('href', 'https://github.com/BESSER-PEARL/BESSER');
    expect(star).toHaveAttribute('target', '_blank');
    expect(star).toHaveAttribute('rel', 'noopener noreferrer');

    const settings = within(nav).getByRole('button', { name: 'Settings' });
    expect(settings.compareDocumentPosition(star) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  // BESSER #831: on a laptop-height window the list was cut off below the fold with no way to reach
  // Traceability and Settings. The list scrolls; the collapse toggle sits outside it and stays visible.
  it('scrolls the navigation list and keeps the collapse toggle outside it', () => {
    render(<WorkspaceSidebar {...defaultProps()} />);

    const nav = screen.getByRole('navigation');
    expect(nav).toHaveClass('min-h-0', 'flex-1', 'overflow-y-auto');
    expect(within(nav).getByRole('button', { name: 'Settings' })).toBeInTheDocument();
    expect(within(nav).queryByRole('button', { name: 'Collapse sidebar' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Collapse sidebar' })).toBeInTheDocument();
  });
});

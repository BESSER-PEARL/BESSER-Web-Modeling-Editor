import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { TooltipProvider } from '@/components/ui/tooltip';
import { GenerateMenu } from '../menus/GenerateMenu';
import { FileMenu } from '../menus/FileMenu';
import { MoreMenu } from '../menus/MoreMenu';
import { TopBarUtilities } from '../menus/TopBarUtilities';
import { QualityCheckMenu } from '../menus/QualityCheckMenu';
import { LanguageSelector } from '../LanguageSelector';
import type { SupportedDiagramType } from '../../../shared/types/project';

// The GitHub control has its own tests; here it only has to be mounted once.
vi.mock('../../../features/github/components/GitHubMenu', () => ({
  GitHubMenu: ({ isAuthenticated, username }: { isAuthenticated: boolean; username?: string }) => (
    <div data-testid="github-menu">{isAuthenticated ? `signed in as ${username}` : 'signed out'}</div>
  ),
}));

const withTooltips = (ui: React.ReactElement) => render(<TooltipProvider>{ui}</TooltipProvider>);
const openMenu = (name: string) => fireEvent.keyDown(screen.getByRole('button', { name }), { key: 'ArrowDown' });

describe('GenerateMenu', () => {
  it('shows a spinner and aria-busy on the trigger while generating', () => {
    withTooltips(<GenerateMenu mode="class" isGenerating primaryGenerateClass="" onGenerate={vi.fn()} />);

    const trigger = screen.getByRole('button', { name: 'Generating…' });
    expect(trigger).toHaveAttribute('aria-busy', 'true');
    expect(trigger.querySelector('svg.animate-spin')).not.toBeNull();
  });

  it('has no busy state when idle and no redundant "Code Generation" heading', () => {
    withTooltips(<GenerateMenu mode="class" isGenerating={false} primaryGenerateClass="" onGenerate={vi.fn()} />);

    const trigger = screen.getByRole('button', { name: 'Generate' });
    expect(trigger).not.toHaveAttribute('aria-busy');
    openMenu('Generate');
    expect(screen.queryByText('Code Generation')).toBeNull();
    for (const item of screen.getAllByRole('menuitem')) {
      expect(item.querySelector('svg')).not.toBeNull();
    }
  });

  it('offers incremental pre-analysis under Constraints on a class diagram', () => {
    const onIncrementalPreanalysis = vi.fn();
    withTooltips(
      <GenerateMenu
        mode="class"
        isGenerating={false}
        primaryGenerateClass=""
        onGenerate={vi.fn()}
        onIncrementalPreanalysis={onIncrementalPreanalysis}
      />,
    );
    openMenu('Generate');
    const constraints = screen.getByRole('menuitem', { name: 'Constraints' });
    expect(constraints.querySelector('svg')).not.toBeNull();
    fireEvent.click(constraints);
    const action = screen.getByRole('menuitem', { name: 'Incremental pre-analysis' });
    expect(action.querySelector('svg')).not.toBeNull();
    fireEvent.click(action);
    expect(onIncrementalPreanalysis).toHaveBeenCalledTimes(1);
  });

  it('offers constraint simplification next to incremental pre-analysis', () => {
    const onConstraintSimplification = vi.fn();
    withTooltips(
      <GenerateMenu
        mode="class"
        isGenerating={false}
        primaryGenerateClass=""
        onGenerate={vi.fn()}
        onIncrementalPreanalysis={vi.fn()}
        onConstraintSimplification={onConstraintSimplification}
      />,
    );
    openMenu('Generate');
    fireEvent.click(screen.getByRole('menuitem', { name: 'Constraints' }));
    const action = screen.getByRole('menuitem', { name: 'Constraint simplification' });
    expect(action.querySelector('svg')).not.toBeNull();
    fireEvent.click(action);
    expect(onConstraintSimplification).toHaveBeenCalledTimes(1);
  });
});

describe('FileMenu', () => {
  const onImportSingleDiagram = vi.fn();
  const renderOpen = (hasProject = true, activeDiagramType: SupportedDiagramType = 'ClassDiagram') => {
    withTooltips(
      <FileMenu
        outlineButtonClass=""
        hasProject={hasProject}
        activeDiagramType={activeDiagramType}
        onOpenProjectHub={vi.fn()}
        onOpenTemplateDialog={vi.fn()}
        onExportProject={vi.fn()}
        onImportSingleDiagram={onImportSingleDiagram}
        onImportBpmnDiagram={vi.fn()}
        onOpenAssistantImportImage={vi.fn()}
        onOpenAssistantImportKg={vi.fn()}
        onImportOwl={vi.fn()}
      />,
    );
    openMenu('File');
  };

  it('has a single Import submenu and no repeated heading', () => {
    renderOpen();

    expect(screen.getAllByRole('menuitem', { name: /import/i })).toHaveLength(1);
    expect(screen.queryByText('Import Class Diagram from')).toBeNull();
    expect(screen.queryByText('Project Actions')).toBeNull();
  });

  // The entry was commented out, so a diagram the editor had exported on its own could not be read back.
  it.each([true, false])('imports a single diagram into the open project (project open: %s)', (hasProject) => {
    onImportSingleDiagram.mockClear();
    renderOpen(hasProject);
    fireEvent.keyDown(screen.getByRole('menuitem', { name: 'Import' }), { key: 'ArrowRight' });
    const item = screen.getByRole('menuitem', { name: /^Diagram file/ });

    if (!hasProject) {
      expect(item).toHaveAttribute('data-disabled');
      return;
    }
    fireEvent.click(item);
    expect(onImportSingleDiagram).toHaveBeenCalledTimes(1);
  });

  // BESSER-PEARL/BESSER#749: Export covers the preview, and the GitHub menu covers sharing.
  it.each([true, false])('offers no Preview Project or Share as Gist entry (project open: %s)', (hasProject) => {
    renderOpen(hasProject);
    const labels = screen.getAllByRole('menuitem').map((item) => item.textContent ?? '');
    expect(labels).toContain('Export Project…');
    expect(labels.some((label) => /preview|gist/i.test(label))).toBe(false);
  });

  it('does not end with a separator when no diagram-specific import applies', () => {
    renderOpen();
    const items = screen.getByRole('menu').children;
    expect(items[items.length - 1]).not.toHaveAttribute('role', 'separator');
  });

  it.each<SupportedDiagramType>(['BPMN', 'KnowledgeGraphDiagram'])(
    'separates the %s import from Export Project',
    (diagramType) => {
      renderOpen(true, diagramType);
      const items = Array.from(screen.getByRole('menu').children);
      const exportIndex = items.findIndex((item) => item.textContent === 'Export Project…');
      expect(items[exportIndex + 1]).toHaveAttribute('role', 'separator');
      expect(items[exportIndex + 2]).toHaveAttribute('role', 'menuitem');
    },
  );

  it('gives every top-level item an icon', () => {
    renderOpen();
    for (const item of screen.getAllByRole('menuitem')) {
      expect(item.querySelector('svg')).not.toBeNull();
    }
  });
});

describe('LanguageSelector', () => {
  it('marks the current language as a checked radio item', () => {
    withTooltips(<LanguageSelector />);
    openMenu('Language');

    const radios = screen.getAllByRole('menuitemradio');
    expect(radios.length).toBeGreaterThan(1);
    const checked = radios.filter((radio) => radio.getAttribute('aria-checked') === 'true');
    expect(checked).toHaveLength(1);
    expect(checked[0]).toHaveTextContent('English');
  });
});

describe('MoreMenu', () => {
  it('collects Deploy, Help, Language and Theme for narrow screens', () => {
    const onToggleTheme = vi.fn();
    withTooltips(
      <MoreMenu
        outlineButtonClass=""
        isDarkTheme={false}
        isAuthenticated={false}
        githubLoading={false}
        isDeploymentAvailable
        onGitHubLogin={vi.fn()}
        onGitHubLogout={vi.fn()}
        onOpenDeployDialog={vi.fn()}
        onOpenHelpDialog={vi.fn()}
        onOpenAboutDialog={vi.fn()}
        onOpenKeyboardShortcuts={vi.fn()}
        onOpenFeedback={vi.fn()}
        onToggleTheme={onToggleTheme}
      />,
    );
    openMenu('More');

    expect(screen.getByRole('menuitem', { name: 'Publish to Render…' })).toHaveAttribute('data-disabled');
    expect(screen.getByRole('menuitem', { name: 'Keyboard Shortcuts ?' })).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: 'Language' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('menuitem', { name: 'Switch to dark mode' }));
    expect(onToggleTheme).toHaveBeenCalledTimes(1);
  });

  const renderMore = (overrides: Partial<React.ComponentProps<typeof MoreMenu>> = {}) =>
    withTooltips(
      <MoreMenu
        outlineButtonClass=""
        isDarkTheme={false}
        isAuthenticated
        githubLoading={false}
        isDeploymentAvailable
        onGitHubLogin={vi.fn()}
        onGitHubLogout={vi.fn()}
        onOpenDeployDialog={vi.fn()}
        onOpenHelpDialog={vi.fn()}
        onOpenAboutDialog={vi.fn()}
        onOpenKeyboardShortcuts={vi.fn()}
        onShowWelcomeGuide={vi.fn()}
        onOpenFeedback={vi.fn()}
        onToggleTheme={vi.fn()}
        {...overrides}
      />,
    );

  it('carries everything the desktop Help menu has', () => {
    const onShowWelcomeGuide = vi.fn();
    renderMore({ onShowWelcomeGuide });
    openMenu('More');

    for (const name of [/Start tutorial/i, /Contribute/, /GitHub Repository/i, /Report a problem/i]) {
      expect(screen.getByRole('menuitem', { name })).toBeInTheDocument();
    }
    fireEvent.click(screen.getByRole('menuitem', { name: /Start tutorial/i }));
    expect(onShowWelcomeGuide).toHaveBeenCalledTimes(1);
  });

  it('says Go live, like the Deploy menu, for a project linked to a repository', () => {
    const onOpenDeployDialog = vi.fn();
    renderMore({ isDeploymentAvailable: false, deployGoesLive: true, onOpenDeployDialog });
    openMenu('More');

    expect(screen.queryByRole('menuitem', { name: 'Publish to Render…' })).toBeNull();
    fireEvent.click(screen.getByRole('menuitem', { name: /Go live/ }));
    expect(onOpenDeployDialog).toHaveBeenCalledTimes(1);
  });
});

describe('QualityCheckMenu', () => {
  it('names the quality check button with its title and state', () => {
    withTooltips(<QualityCheckMenu outlineButtonClass="" qualityCheckState="valid" onQualityCheck={vi.fn()} />);

    expect(screen.getByRole('button', { name: 'Quality Check: Validated' })).toBeInTheDocument();
  });

  it('offers the syntactic and semantic checks in a menu when a semantic check is given', () => {
    const onQualityCheck = vi.fn();
    const onSemanticCheck = vi.fn();
    withTooltips(<QualityCheckMenu outlineButtonClass="" onQualityCheck={onQualityCheck} onSemanticCheck={onSemanticCheck} />);

    openMenu('Quality Check');
    fireEvent.click(screen.getByRole('menuitem', { name: 'Semantic check' }));
    openMenu('Quality Check');
    fireEvent.click(screen.getByRole('menuitem', { name: 'Syntactic check' }));

    expect(onSemanticCheck).toHaveBeenCalledTimes(1);
    expect(onQualityCheck).toHaveBeenCalledTimes(1);
  });

  it('reads as a menu like the others: a chevron from md, and an icon on each item', () => {
    withTooltips(<QualityCheckMenu outlineButtonClass="" onQualityCheck={vi.fn()} onSemanticCheck={vi.fn()} />);

    const trigger = screen.getByRole('button', { name: 'Quality Check' });
    const fileLike = 'hidden size-3 opacity-50 md:block';
    expect(trigger.querySelector('svg.lucide-chevron-down')?.getAttribute('class')).toContain(fileLike);
    openMenu('Quality Check');
    const items = screen.getAllByRole('menuitem');
    expect(items).toHaveLength(2);
    for (const item of items) expect(item.querySelector('svg')).not.toBeNull();
  });
});

describe('TopBarUtilities', () => {
  it('renders the single GitHub control with the sign-in state', () => {
    withTooltips(
      <TopBarUtilities
        outlineButtonClass=""
        isDarkTheme={false}
        isAuthenticated
        username="ana"
        githubLoading={false}
        hasStarred
        starLoading={false}
        onToggleTheme={vi.fn()}
        onGitHubLogin={vi.fn()}
        onGitHubLogout={vi.fn()}
        onToggleStar={vi.fn()}
      />,
    );

    expect(screen.getAllByTestId('github-menu')).toHaveLength(1);
    expect(screen.getByTestId('github-menu')).toHaveTextContent('signed in as ana');
    // What's new moved to the sidebar's foot (#911).
    expect(screen.queryByRole('button', { name: /What's new/ })).toBeNull();
  });
});

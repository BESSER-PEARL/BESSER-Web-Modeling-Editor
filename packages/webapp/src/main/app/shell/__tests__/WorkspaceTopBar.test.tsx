/**
 * The whole top bar: which controls it carries and in what order. The agent's
 * Personalize entry lives in the sidebar's Agent group, not here; the GUI
 * editor's Personalize button is a different feature and stays.
 */

import React from 'react';
import { render, screen } from '@testing-library/react';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { TooltipProvider } from '@/components/ui/tooltip';
import { WorkspaceTopBar } from '../WorkspaceTopBar';
import type { WorkspaceTopBarProps } from '../topbar-types';
import type { SupportedDiagramType } from '../../../shared/types/project';

vi.mock('../../../features/github/components/GitHubMenu', () => ({ GitHubMenu: () => null }));
vi.mock('../../../features/whats-new/WhatsNewMenu', () => ({ WhatsNewMenu: () => null }));

beforeAll(() => {
  if (!('ResizeObserver' in window)) {
    (window as unknown as { ResizeObserver: unknown }).ResizeObserver = class {
      observe() {}
      unobserve() {}
      disconnect() {}
    };
  }
});

const renderTopBar = (activeDiagramType: SupportedDiagramType, overrides: Partial<WorkspaceTopBarProps> = {}) => {
  const props = {
    isDarkTheme: false,
    headerBackgroundClass: '',
    outlineButtonClass: '',
    primaryGenerateClass: '',
    showQualityCheck: false,
    generatorMode: 'class',
    isGenerating: false,
    isAuthenticated: false,
    githubLoading: false,
    hasProject: true,
    isDeploymentAvailable: false,
    onOpenProjectHub: vi.fn(),
    onOpenTemplateDialog: vi.fn(),
    onExportProject: vi.fn(),
    onImportSingleDiagram: vi.fn(),
    onImportBpmnDiagram: vi.fn(),
    onOpenAssistantImportImage: vi.fn(),
    onOpenAssistantImportKg: vi.fn(),
    onImportOwl: vi.fn(),
    onGenerate: vi.fn(),
    onQualityCheck: vi.fn(),
    onToggleTheme: vi.fn(),
    onGitHubLogin: vi.fn(),
    onGitHubLogout: vi.fn(),
    hasStarred: false,
    starLoading: false,
    onToggleStar: vi.fn(),
    onOpenDeployDialog: vi.fn(),
    onOpenHelpDialog: vi.fn(),
    onOpenAboutDialog: vi.fn(),
    onOpenFeedback: vi.fn(),
    onOpenKeyboardShortcuts: vi.fn(),
    activeDiagramType,
    onSwitchDiagramType: vi.fn(),
    projectNameDraft: 'Project',
    onProjectNameDraftChange: vi.fn(),
    onProjectRename: vi.fn(),
    isMobileNavOpen: false,
    onOpenMobileNav: vi.fn(),
    mobileNavTriggerRef: React.createRef<HTMLButtonElement>(),
    // What the shell used to pass for the top bar's agent button.
    onOpenPersonalizeDialog: vi.fn(),
    ...overrides,
  } as unknown as WorkspaceTopBarProps;
  return render(
    <TooltipProvider>
      <WorkspaceTopBar {...props} />
    </TooltipProvider>,
  );
};

describe('WorkspaceTopBar Personalize', () => {
  it('has no Personalize button on the agent diagram', () => {
    renderTopBar('AgentDiagram');
    expect(screen.queryByRole('button', { name: 'Personalize' })).toBeNull();
  });

  it('keeps the GUI editor its own Personalize button', () => {
    renderTopBar('GUINoCodeDiagram');
    expect(screen.getByRole('button', { name: 'Personalize' })).toBeInTheDocument();
  });
});

describe('WorkspaceTopBar order (#911)', () => {
  const position = (name: string | RegExp) => {
    const buttons = screen.getAllByRole('button');
    return buttons.indexOf(screen.getByRole('button', { name }));
  };

  it('puts every function before Help: File, Generate, Deploy, Quality check, Help', () => {
    renderTopBar('ClassDiagram', { showQualityCheck: true });

    const order = ['File', 'Generate', 'Deploy', 'Quality Check', 'Help'].map((name) => position(name));
    expect(order).toEqual([...order].sort((a, b) => a - b));
    expect(order.every((index) => index >= 0)).toBe(true);
  });

  it('puts the agent variant choice between Deploy and Quality check', () => {
    renderTopBar('AgentDiagram', { showQualityCheck: true, showAgentVariantSelector: true });

    const select = screen.getByRole('combobox', { name: 'Select agent model variant' });
    const deploy = screen.getByRole('button', { name: 'Deploy' });
    const quality = screen.getByRole('button', { name: 'Quality Check' });
    expect(deploy.compareDocumentPosition(select) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(select.compareDocumentPosition(quality) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('puts Help right after Deploy where there is no Quality check', () => {
    renderTopBar('GUINoCodeDiagram', { showQualityCheck: false });

    expect(position('Help')).toBeGreaterThan(position('Deploy'));
    expect(screen.queryByRole('button', { name: /Quality Check/ })).toBeNull();
  });
});

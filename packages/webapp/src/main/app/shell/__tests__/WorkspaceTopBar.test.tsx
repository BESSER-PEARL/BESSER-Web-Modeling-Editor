/**
 * The whole top bar: which controls it carries and in what order. The agent's
 * Personalize entry lives in the sidebar's Agent group, not here; the GUI
 * editor's Personalize button is a different feature and stays.
 */

import React from 'react';
import { act, render, screen } from '@testing-library/react';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { TooltipProvider } from '@/components/ui/tooltip';
import { WorkspaceTopBar } from '../WorkspaceTopBar';
import type { WorkspaceTopBarProps } from '../topbar-types';
import type { SupportedDiagramType } from '../../../shared/types/project';
import { GUI_VARIANTS_STATE_EVENT } from '../../../shared/constants/gui-personalize-event';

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

    const order = ['File', 'Generate', 'Test and deploy', 'Quality Check', 'Help'].map((name) => position(name));
    expect(order).toEqual([...order].sort((a, b) => a - b));
    expect(order.every((index) => index >= 0)).toBe(true);
  });

  it('puts the agent variant choice between Deploy and Quality check', () => {
    renderTopBar('AgentDiagram', {
      showQualityCheck: true,
      showAgentVariantSelector: true,
      agentVariantOptions: [{ id: 'v1', label: 'Senior' }],
    });

    const select = screen.getByRole('combobox', { name: 'Select agent model variant' });
    const deploy = screen.getByRole('button', { name: 'Test and deploy' });
    const quality = screen.getByRole('button', { name: 'Quality Check' });
    expect(deploy.compareDocumentPosition(select) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(select.compareDocumentPosition(quality) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('shows no variant choice while the agent has no personalized variant', () => {
    renderTopBar('AgentDiagram', { showQualityCheck: true, showAgentVariantSelector: true });

    expect(screen.queryByRole('combobox', { name: 'Select agent model variant' })).toBeNull();
    expect(screen.queryByText('Variant')).toBeNull();
  });

  it('shows no page variant choice while the selected page has no variant', () => {
    renderTopBar('GUINoCodeDiagram', { showQualityCheck: false });
    act(() => {
      window.dispatchEvent(new CustomEvent(GUI_VARIANTS_STATE_EVENT, { detail: { options: [], activeId: null } }));
    });
    expect(screen.queryByRole('combobox', { name: 'Select page variant' })).toBeNull();

    act(() => {
      window.dispatchEvent(
        new CustomEvent(GUI_VARIANTS_STATE_EVENT, { detail: { options: [{ id: 'p1', label: 'Senior' }], activeId: null } }),
      );
    });
    expect(screen.getByRole('combobox', { name: 'Select page variant' })).toBeInTheDocument();
  });

  it('puts Help right after Deploy where there is no Quality check', () => {
    renderTopBar('GUINoCodeDiagram', { showQualityCheck: false });

    expect(position('Help')).toBeGreaterThan(position('Test and deploy'));
    expect(screen.queryByRole('button', { name: /Quality Check/ })).toBeNull();
  });
});

describe('WorkspaceTopBar label fit', () => {
  // jsdom has no layout: pretend the row and its groups overflow until the header reaches `fitsAt`.
  const fakeLayout = (fitsAt: string | null) => {
    const levels = ['all', 'core', 'menus', 'icons', 'tight'];
    const header = () => document.querySelector('header') as HTMLElement | null;
    const fits = () => {
      const level = header()?.dataset.labels;
      return fitsAt !== null && level !== undefined && levels.indexOf(level) >= levels.indexOf(fitsAt);
    };
    const scroll = vi.spyOn(HTMLElement.prototype, 'scrollWidth', 'get').mockImplementation(() => (fits() ? 100 : 200));
    const client = vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(() => 100);
    return () => {
      scroll.mockRestore();
      client.mockRestore();
    };
  };

  it('shows the fullest label level at which the row does not overflow', () => {
    const restore = fakeLayout('menus');
    try {
      renderTopBar('ClassDiagram');
      expect(document.querySelector('header')?.dataset.labels).toBe('menus');
    } finally {
      restore();
    }
  });

  it('keeps every label when everything fits', () => {
    const restore = fakeLayout('all');
    try {
      renderTopBar('ClassDiagram');
      expect(document.querySelector('header')?.dataset.labels).toBe('all');
    } finally {
      restore();
    }
  });

  it('collapses the menu labels together, each trigger keeping its name', () => {
    renderTopBar('ClassDiagram', { showQualityCheck: true });

    const labelClass = (name: string) => screen.getByRole('button', { name }).querySelector('span')?.className;
    const menus = ['File', 'Generate', 'Test and deploy', 'Help'].map(labelClass);
    expect(new Set(menus).size).toBe(1);
    expect(menus[0]).toContain('group-data-[labels=icons]/topbar:hidden');
  });
});

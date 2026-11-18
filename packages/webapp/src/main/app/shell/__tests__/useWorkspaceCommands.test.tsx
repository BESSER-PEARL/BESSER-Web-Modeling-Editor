import { renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { UMLDiagramType } from '@besser/wme';
import { useWorkspaceCommands } from '../useWorkspaceCommands';

const handlers = () => ({
  perspectives: undefined,
  generatorMode: 'class' as const,
  isDarkTheme: false,
  onSwitchUml: vi.fn(),
  onSwitchDiagramType: vi.fn(),
  onNavigate: vi.fn(),
  onOpenProjectHub: vi.fn(),
  onOpenTemplateDialog: vi.fn(),
  onExportProject: vi.fn(),
  onGenerate: vi.fn(),
  onQualityCheck: vi.fn(),
  onToggleTheme: vi.fn(),
  onOpenAssistant: vi.fn(),
  onOpenHelp: vi.fn(),
  onOpenKeyboardShortcuts: vi.fn(),
  onOpenAbout: vi.fn(),
});

describe('useWorkspaceCommands', () => {
  it('lists every editor, project action, generator and preference, each calling its existing handler', () => {
    const h = handlers();
    const { result } = renderHook(() => useWorkspaceCommands(h));
    const byId = new Map(result.current.map((action) => [action.id, action]));
    const categories = new Set(result.current.map((action) => action.category));
    expect([...categories]).toEqual(['Editors', 'File', 'Generate', 'Navigation', 'Actions', 'Preferences', 'Help']);

    byId.get(`editor-${UMLDiagramType.ObjectDiagram}`)!.onSelect();
    expect(h.onSwitchUml).toHaveBeenCalledWith(UMLDiagramType.ObjectDiagram);
    byId.get('editor-QuantumCircuitDiagram')!.onSelect();
    expect(h.onSwitchDiagramType).toHaveBeenCalledWith('QuantumCircuitDiagram');

    byId.get('file-new')!.onSelect();
    expect(h.onOpenProjectHub).toHaveBeenCalledWith('create');
    byId.get('file-template')!.onSelect();
    expect(h.onOpenTemplateDialog).toHaveBeenCalled();

    const django = result.current.find((action) => action.id.startsWith('generate-django'))!;
    expect(django.label).toBe('Generate Django Project');
    django.onSelect();
    expect(h.onGenerate).toHaveBeenCalledWith('django', undefined);

    byId.get('toggle-theme')!.onSelect();
    expect(h.onToggleTheme).toHaveBeenCalled();
    byId.get('open-assistant')!.onSelect();
    expect(h.onOpenAssistant).toHaveBeenCalled();
    // The current language is not offered.
    expect(byId.has('language-en')).toBe(false);
    expect(byId.has('language-de')).toBe(true);
  });

  it('hides editors whose perspective is turned off', () => {
    const h = { ...handlers(), perspectives: { QuantumCircuitDiagram: false } as never };
    const { result } = renderHook(() => useWorkspaceCommands(h));
    expect(result.current.some((action) => action.id === 'editor-QuantumCircuitDiagram')).toBe(false);
  });
});

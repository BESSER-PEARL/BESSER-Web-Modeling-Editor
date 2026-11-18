import React, { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import type { UMLDiagramType } from '@besser/wme';
import {
  BookOpen,
  Bot,
  Code2,
  Download,
  FilePlus,
  FolderKanban,
  FolderOpen,
  Info,
  Keyboard,
  Languages,
  LayoutTemplate,
  Moon,
  Settings,
  ShieldCheck,
  Sun,
  Upload,
} from 'lucide-react';
import type { CommandAction } from '../../shared/components/command-palette/CommandPalette';
import { SUPPORTED_LANGUAGES } from '../../shared/i18n/languages';
import { track } from '../../shared/services/analytics/events';
import type { PerspectiveSettings, SupportedDiagramType } from '../../shared/types/project';
import { isPerspectiveVisible, toSupportedDiagramType } from '../../shared/types/project';
import type { GeneratorMenuMode, GeneratorType } from '../../shared/types/workspace-types';
import { GENERATOR_MENU_CONFIG, type GeneratorMenuAction } from './menus/generator-menu-config';
import { NON_UML_EDITOR_ITEMS, ROUTE_ITEMS, UML_ITEMS } from './workspace-navigation';

interface WorkspaceCommandHandlers {
  perspectives: PerspectiveSettings | undefined;
  generatorMode: GeneratorMenuMode;
  isDarkTheme: boolean;
  onSwitchUml: (type: UMLDiagramType) => void;
  onSwitchDiagramType: (type: SupportedDiagramType) => void;
  onNavigate: (path: string) => void;
  onOpenProjectHub: (step?: 'create' | 'open' | 'import') => void;
  onOpenTemplateDialog: () => void;
  onExportProject: () => void;
  onGenerate: (type: GeneratorType, config?: Record<string, any>) => void;
  onQualityCheck: () => void;
  onToggleTheme: () => void;
  onOpenAssistant: () => void;
  onOpenHelp: () => void;
  onOpenKeyboardShortcuts: () => void;
  onOpenAbout: () => void;
}

const icon = (Icon: React.ComponentType<{ className?: string }>) => <Icon className="size-4" />;

/**
 * The command palette's actions: every visible editor, the File menu's project actions, the active
 * diagram's generators, settings, theme, language, the assistant and help. Each one calls the same
 * handler as its menu or sidebar entry; the palette adds no behaviour of its own.
 */
export function useWorkspaceCommands(h: WorkspaceCommandHandlers): CommandAction[] {
  const { t, i18n } = useTranslation();
  const language = i18n.resolvedLanguage;

  return useMemo(() => {
    const editors: CommandAction[] = [
      ...UML_ITEMS.filter((item) => isPerspectiveVisible(h.perspectives, toSupportedDiagramType(item.type))).map(
        (item): CommandAction => ({
          id: `editor-${item.type}`,
          label: t(item.labelKey),
          keywords: t('shared.commandPalette.keywords.editor'),
          icon: item.icon,
          category: 'Editors',
          onSelect: () => h.onSwitchUml(item.type),
        }),
      ),
      ...NON_UML_EDITOR_ITEMS.filter((item) => isPerspectiveVisible(h.perspectives, item.type)).map(
        (item): CommandAction => ({
          id: `editor-${item.type}`,
          label: t(item.labelKey),
          keywords: t('shared.commandPalette.keywords.editor'),
          icon: item.icon,
          category: 'Editors',
          onSelect: () => h.onSwitchDiagramType(item.type),
        }),
      ),
    ];

    const file: CommandAction[] = [
      {
        id: 'file-hub',
        label: t('topbar.openProjectHub'),
        icon: icon(FolderKanban),
        category: 'File',
        onSelect: () => h.onOpenProjectHub(),
      },
      {
        id: 'file-new',
        label: t('menu.file.newProject'),
        icon: icon(FilePlus),
        category: 'File',
        onSelect: () => h.onOpenProjectHub('create'),
      },
      {
        id: 'file-open',
        label: t('menu.file.openProject'),
        icon: icon(FolderOpen),
        category: 'File',
        onSelect: () => h.onOpenProjectHub('open'),
      },
      {
        id: 'file-import',
        label: t('menu.file.importProject'),
        icon: icon(Upload),
        category: 'File',
        onSelect: () => h.onOpenProjectHub('import'),
      },
      {
        id: 'file-template',
        label: t('menu.file.loadTemplate'),
        icon: icon(LayoutTemplate),
        category: 'File',
        onSelect: h.onOpenTemplateDialog,
      },
      {
        id: 'file-export',
        label: t('menu.file.exportProject'),
        icon: icon(Download),
        category: 'File',
        onSelect: h.onExportProject,
      },
    ];

    // The Generate menu's leaves for the active diagram, groups flattened.
    const generatorActions: Array<{ action: GeneratorMenuAction; group?: string }> = [];
    for (const entry of GENERATOR_MENU_CONFIG[h.generatorMode]) {
      if (entry.kind === 'action') generatorActions.push({ action: entry });
      if (entry.kind === 'group') {
        const group = entry.labelKey ? t(entry.labelKey) : entry.label;
        for (const action of entry.actions) generatorActions.push({ action, group });
      }
    }
    const generate = generatorActions.map(
      ({ action, group }): CommandAction => ({
        id: `generate-${action.generator}-${action.label}`,
        label: t('shared.commandPalette.actions.generateTarget', {
          name: action.labelKey ? t(action.labelKey) : action.label,
        }),
        keywords: group,
        icon: icon(Code2),
        category: 'Generate',
        onSelect: () => h.onGenerate(action.generator, action.config),
      }),
    );

    const navigation: CommandAction[] = [
      ...ROUTE_ITEMS.map(
        (item): CommandAction => ({
          id: `go-${item.path}`,
          label: t('shared.commandPalette.actions.goSettings'),
          icon: icon(Settings),
          category: 'Navigation',
          onSelect: () => h.onNavigate(item.path),
        }),
      ),
      {
        id: 'quality-check',
        label: t('topbar.quality.title'),
        icon: icon(ShieldCheck),
        category: 'Navigation',
        onSelect: h.onQualityCheck,
      },
    ];

    const actions: CommandAction[] = [
      {
        id: 'open-assistant',
        label: t('shared.commandPalette.actions.openAssistant'),
        icon: icon(Bot),
        category: 'Actions',
        onSelect: h.onOpenAssistant,
      },
    ];

    const preferences: CommandAction[] = [
      {
        id: 'toggle-theme',
        label: h.isDarkTheme ? t('topbar.switchToLight') : t('topbar.switchToDark'),
        keywords: t('shared.commandPalette.keywords.theme'),
        icon: h.isDarkTheme ? icon(Sun) : icon(Moon),
        category: 'Preferences',
        onSelect: h.onToggleTheme,
      },
      ...SUPPORTED_LANGUAGES.filter((lang) => lang.code !== language).map(
        (lang): CommandAction => ({
          id: `language-${lang.code}`,
          label: t('shared.commandPalette.actions.setLanguage', { name: lang.nativeName }),
          keywords: `${t('topbar.language')} ${lang.englishName}`,
          icon: icon(Languages),
          category: 'Preferences',
          onSelect: () => {
            track('language_changed', { from: language ?? 'en', to: lang.code });
            void i18n.changeLanguage(lang.code);
          },
        }),
      ),
    ];

    const help: CommandAction[] = [
      {
        id: 'help-guide',
        label: t('menu.help.howItWorks'),
        icon: icon(BookOpen),
        category: 'Help',
        onSelect: h.onOpenHelp,
      },
      {
        id: 'help-shortcuts',
        label: t('menu.help.keyboardShortcuts'),
        icon: icon(Keyboard),
        category: 'Help',
        onSelect: h.onOpenKeyboardShortcuts,
      },
      {
        id: 'help-about',
        label: t('menu.help.aboutBesser'),
        icon: icon(Info),
        category: 'Help',
        onSelect: h.onOpenAbout,
      },
    ];

    return [...editors, ...file, ...generate, ...navigation, ...actions, ...preferences, ...help];
    // `h` is rebuilt every render; depend on its members instead.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    t,
    i18n,
    language,
    h.perspectives,
    h.generatorMode,
    h.isDarkTheme,
    h.onSwitchUml,
    h.onSwitchDiagramType,
    h.onNavigate,
    h.onOpenProjectHub,
    h.onOpenTemplateDialog,
    h.onExportProject,
    h.onGenerate,
    h.onQualityCheck,
    h.onToggleTheme,
    h.onOpenAssistant,
    h.onOpenHelp,
    h.onOpenKeyboardShortcuts,
    h.onOpenAbout,
  ]);
}

import React from 'react';
import { useTranslation } from 'react-i18next';
import {
  ChevronDown,
  Database,
  Download,
  FileInput,
  FileJson,
  FilePlus,
  FileSpreadsheet,
  FileText,
  FolderOpen,
  Github,
  Image,
  LayoutTemplate,
  Network,
  Share2,
  Upload,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import type { SupportedDiagramType } from '../../../shared/types/project';
import { getWorkspaceContext } from '../../../shared/utils/workspaceContext';
import { HeaderTooltip } from './HeaderTooltip';
import { MENU_LABEL } from './headerLabels';

interface FileMenuProps {
  outlineButtonClass: string;
  hasProject: boolean;
  activeDiagramType: SupportedDiagramType;
  /** Opens the Project Hub; an optional step targets New / Open / Import directly. */
  onOpenProjectHub: (step?: 'create' | 'open' | 'import' | 'spreadsheet' | 'github') => void;
  onOpenTemplateDialog: () => void;
  onExportProject: () => void;
  onImportSingleDiagram: () => void;
  onImportBpmnDiagram: () => void;
  onOpenAssistantImportImage: () => void;
  onOpenAssistantImportKg: () => void;
  onOpenTextImport: () => void;
  onImportOwl: () => void;
}

/** Section header inside top-bar menus (File > Import, Help > Community). */
export const menuGroupLabelClass = 'px-2 pb-1 pt-1.5 text-xs font-medium text-muted-foreground';

/** Pulls a submenu clear of its parent's padding and border so the two never overlap. */
export const SUBMENU_OFFSETS = { sideOffset: 6, alignOffset: -5 } as const;

export const FileMenu: React.FC<FileMenuProps> = ({
  outlineButtonClass,
  hasProject,
  activeDiagramType,
  onOpenProjectHub,
  onOpenTemplateDialog,
  onExportProject,
  onImportSingleDiagram,
  onImportBpmnDiagram,
  onOpenAssistantImportImage,
  onOpenAssistantImportKg,
  onOpenTextImport,
  onImportOwl,
}) => {
  const { t } = useTranslation();
  const { isKgContext } = getWorkspaceContext(activeDiagramType);
  // The diagram-specific imports below get a separator; without one the menu ends on Export.
  const hasDiagramImport = activeDiagramType === 'BPMN' || isKgContext;
  const title = t('menu.file.title');
  return (
    <DropdownMenu>
      <HeaderTooltip label={title}>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="sm" className={`gap-2 ${outlineButtonClass}`} aria-label={title}>
            <FileText className="size-4" aria-hidden="true" />
            <span className={MENU_LABEL}>{title}</span>
            <ChevronDown className="hidden size-3 opacity-50 md:block" aria-hidden="true" />
          </Button>
        </DropdownMenuTrigger>
      </HeaderTooltip>
      <DropdownMenuContent className="w-64" align="end">
        <DropdownMenuItem onClick={() => onOpenProjectHub('create')}>
          <FilePlus className="mr-2 size-4" />
          {t('menu.file.newProject')}
        </DropdownMenuItem>
        <DropdownMenuItem onClick={() => onOpenProjectHub('open')}>
          <FolderOpen className="mr-2 size-4" />
          {t('menu.file.openProject')}
        </DropdownMenuItem>
        <DropdownMenuSub>
          <DropdownMenuSubTrigger>
            <Upload className="mr-2 size-4" />
            {t('menu.file.import')}
          </DropdownMenuSubTrigger>
          <DropdownMenuSubContent className="w-60" {...SUBMENU_OFFSETS}>
            <DropdownMenuGroup>
              <DropdownMenuLabel className={menuGroupLabelClass}>
                {t('menu.file.importGroupProject', { defaultValue: 'Project' })}
              </DropdownMenuLabel>
              <DropdownMenuItem onClick={() => onOpenProjectHub('import')}>
                <FileJson className="mr-2 size-4" />
                {t('menu.file.importProjectFile')}
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => onOpenProjectHub('spreadsheet')}>
                <FileSpreadsheet className="mr-2 size-4" />
                {t('menu.file.fromSpreadsheet')}
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => onOpenProjectHub('github')}>
                <Github className="mr-2 size-4" />
                {t('menu.file.fromGithub')}
              </DropdownMenuItem>
            </DropdownMenuGroup>
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={onImportSingleDiagram} disabled={!hasProject}>
              <FileInput className="mr-2 size-4" />
              {t('menu.file.importDiagram', { defaultValue: 'Diagram file (.json / .py / .bpmn)…' })}
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuGroup>
              <DropdownMenuLabel className={menuGroupLabelClass}>
                {t('menu.file.importGroupClassDiagram', { defaultValue: 'Class Diagram from' })}
              </DropdownMenuLabel>
              <DropdownMenuItem onClick={onOpenTextImport} disabled={!hasProject}>
                <Database className="mr-2 size-4" />
                {t('menu.file.importText')}
              </DropdownMenuItem>
              <DropdownMenuItem onClick={onOpenAssistantImportImage} disabled={!hasProject}>
                <Image className="mr-2 size-4" />
                {t('menu.file.importImage', { defaultValue: 'Image…' })}
              </DropdownMenuItem>
              <DropdownMenuItem onClick={onOpenAssistantImportKg} disabled={!hasProject}>
                <Share2 className="mr-2 size-4" />
                {t('menu.file.importKnowledgeGraph', { defaultValue: 'Knowledge Graph…' })}
              </DropdownMenuItem>
            </DropdownMenuGroup>
          </DropdownMenuSubContent>
        </DropdownMenuSub>
        <DropdownMenuSeparator />
        <DropdownMenuItem onClick={onOpenTemplateDialog}>
          <LayoutTemplate className="mr-2 size-4" />
          {t('menu.file.loadTemplate')}
        </DropdownMenuItem>
        <DropdownMenuItem onClick={onExportProject}>
          <Download className="mr-2 size-4" />
          {t('menu.file.exportProject')}
        </DropdownMenuItem>
        {hasDiagramImport && <DropdownMenuSeparator />}
        {activeDiagramType === 'BPMN' && (
          <DropdownMenuItem onClick={onImportBpmnDiagram} disabled={!hasProject}>
            <FileInput className="mr-2 size-4" />
            {t('menu.file.importBpmnDiagram')}
          </DropdownMenuItem>
        )}
        {isKgContext && (
          <DropdownMenuItem onClick={onImportOwl} disabled={!hasProject}>
            <Network className="mr-2 size-4" />
            {t('menu.file.importKgOwl')}
          </DropdownMenuItem>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
};

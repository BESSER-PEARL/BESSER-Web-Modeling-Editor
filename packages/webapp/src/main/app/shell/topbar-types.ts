import type React from 'react';
import type { SupportedDiagramType } from '../../shared/types/project';
import type { GeneratorMenuMode, GeneratorType } from '../../shared/types/workspace-types';
import type { QualityCheckResult, QualityCheckState } from '../../shared/types/quality-check';

export interface AgentVariantOption {
  id: string;
  label: string;
  description?: string;
}

export interface WorkspaceTopBarProps {
  isDarkTheme: boolean;
  headerBackgroundClass: string;
  outlineButtonClass: string;
  primaryGenerateClass: string;
  showQualityCheck: boolean;
  generatorMode: GeneratorMenuMode;
  isGenerating: boolean;
  isAuthenticated: boolean;
  username?: string;
  githubLoading: boolean;
  hasProject: boolean;
  isDeploymentAvailable: boolean;
  /** Deploy puts the linked repo online (Go live) instead of rebuilding the app. */
  deployGoesLive?: boolean;
  /** Opens the Project Hub; an optional step targets New / Open / Import directly. */
  onOpenProjectHub: (step?: 'create' | 'open' | 'import' | 'spreadsheet' | 'github') => void;
  onOpenTemplateDialog: () => void;
  onExportProject: () => void;
  onImportSingleDiagram: () => void;
  onImportBpmnDiagram: () => void;
  onOpenAssistantImportImage: () => void;
  onOpenAssistantImportKg: () => void;
  onImportOwl: () => void;
  onGenerate: (type: GeneratorType, config?: Record<string, any>) => void;
  onOpenPersonalizeDialog?: () => void;
  onOpenRecommendPersonalizationDialog?: () => void;
  onOpenPersonalizationOverview?: () => void;
  onQualityCheck: () => Promise<QualityCheckResult>;
  /** When set, the quality check becomes a menu offering this semantic check too. */
  onSemanticCheck?: () => Promise<void>;
  qualityCheckState?: QualityCheckState;
  showAgentVariantSelector?: boolean;
  agentVariantOptions?: AgentVariantOption[];
  activeAgentVariantId?: string;
  onAgentVariantChange?: (variantId: string) => void;
  onToggleTheme: () => void;
  onGitHubLogin: () => void;
  onGitHubLogout: () => void;
  /** A repository was opened from the GitHub menu: show its summary in the assistant. */
  onRepoOpened?: (summary: string) => void;
  hasStarred: boolean;
  starLoading: boolean;
  onToggleStar: () => void;
  onOpenDeployDialog: () => void;
  /** Opens the test-link dialog; undefined when the server offers no test links. */
  onOpenTestLink?: () => void;
  /** The project has a web app to put on a test link. */
  canGetTestLink?: boolean;
  /** Shows or hides the test app beside the canvas; undefined when there is no room or no test links. */
  onToggleAppPreview?: () => void;
  isAppPreviewOpen?: boolean;
  onOpenHelpDialog: () => void;
  onOpenAboutDialog: () => void;
  onOpenFeedback: () => void;
  onOpenKeyboardShortcuts: () => void;
  onShowWelcomeGuide?: () => void;
  activeDiagramType: SupportedDiagramType;
  onSwitchDiagramType: (type: SupportedDiagramType) => void;
  onDeriveComponentDiagram?: () => void;
  onDeriveDeploymentDiagram?: () => void;
  onGenerateDockerCompose?: () => void;
  projectNameDraft: string;
  onProjectNameDraftChange: (value: string) => void;
  onProjectRename: () => void;
  /** Whether the assistant drawer is open (the "Describe" view). */
  isAssistantOpen?: boolean;
  /** Opens or closes the assistant drawer; undefined hides the Model | Describe switch. */
  onAssistantOpenChange?: (open: boolean) => void;
  /** Mobile navigation drawer (below md). */
  isMobileNavOpen: boolean;
  onOpenMobileNav: () => void;
  mobileNavTriggerRef: React.RefObject<HTMLButtonElement>;
  /** BESSER Lab: the actions of the open change, shown in place of the File, Generate and Deploy menus. */
  labActions?: React.ReactNode;
}

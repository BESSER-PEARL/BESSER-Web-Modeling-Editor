import React from 'react';
import { useTranslation } from 'react-i18next';
import { CheckCircle, ChevronDown, Moon, Star, Sun } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { inputBaseClass } from '@/components/ui/input';
import { cn } from '@/lib/utils';
import { LAB_BUILD } from '../../../shared/constants/constant';
import type { QualityCheckResult, QualityCheckState } from '../../../shared/types/quality-check';
import { GitHubMenu } from '../../../features/github/components/GitHubMenu';
import { WhatsNewMenu } from '../../../features/whats-new/WhatsNewMenu';
import type { SupportedDiagramType } from '../../../shared/types/project';
import type { AgentVariantOption } from '../topbar-types';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { HeaderTooltip } from './HeaderTooltip';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';

// Radix Select reserves '' for "no value"; the base model is a real choice.
const BASE_AGENT_VARIANT = '__base__';

interface TopBarUtilitiesProps {
  showQualityCheck: boolean;
  outlineButtonClass: string;
  isDarkTheme: boolean;
  isAuthenticated: boolean;
  username?: string;
  githubLoading: boolean;
  hasStarred: boolean;
  starLoading: boolean;
  qualityCheckState?: QualityCheckState;
  showAgentVariantSelector?: boolean;
  agentVariantOptions?: AgentVariantOption[];
  activeAgentVariantId?: string;
  onAgentVariantChange?: (variantId: string) => void;
  /** When provided, JS overrides the xl CSS breakpoint for text label visibility. */
  showXlLabels?: boolean;
  /** When provided, JS overrides the 2xl CSS breakpoint for text label visibility. */
  show2xlLabels?: boolean;
  onQualityCheck: () => Promise<QualityCheckResult>;
  /** When set, the quality check button opens a menu with the syntactic and semantic checks. */
  onSemanticCheck?: () => Promise<void>;
  onToggleTheme: () => void;
  onGitHubLogin: () => void;
  onGitHubLogout: () => void;
  onToggleStar: () => void;
  onRepoOpened?: (summary: string) => void;
  onSwitchDiagramType: (type: SupportedDiagramType) => void;
}

export const TopBarUtilities: React.FC<TopBarUtilitiesProps> = ({
  showQualityCheck,
  outlineButtonClass,
  isDarkTheme,
  isAuthenticated,
  username,
  githubLoading,
  hasStarred,
  starLoading,
  qualityCheckState,
  showAgentVariantSelector,
  agentVariantOptions,
  activeAgentVariantId,
  onAgentVariantChange,
  showXlLabels,
  show2xlLabels,
  onQualityCheck,
  onSemanticCheck,
  onToggleTheme,
  onGitHubLogin,
  onGitHubLogout,
  onToggleStar,
  onRepoOpened,
  onSwitchDiagramType,
}) => {
  const { t } = useTranslation();

  const activeVariantLabel = !activeAgentVariantId
    ? t('topbar.baseAgentModel')
    : (agentVariantOptions?.find((o) => o.id === activeAgentVariantId)?.label ?? t('topbar.baseAgentModel'));

  // Helper: when parent passes a JS-computed boolean, use it; otherwise fall back to the Tailwind class.
  const xlClass = (show: boolean | undefined, visibleClass: string, hiddenFallback: string) =>
    show !== undefined ? (show ? visibleClass : 'hidden') : hiddenFallback;


  const qualityStateLabel = qualityCheckState === 'valid'
    ? t('topbar.quality.validated')
    : qualityCheckState === 'errors'
      ? t('topbar.quality.issues')
      : qualityCheckState === 'stale'
        ? t('topbar.quality.needsRecheck')
        : qualityCheckState === 'not_validated'
          ? t('topbar.quality.notValidated')
          : null;

  const qualityLabel = qualityStateLabel
    ? `${t('topbar.quality.title')}: ${qualityStateLabel}`
    : t('topbar.quality.title');
  const themeLabel = isDarkTheme ? t('topbar.switchToLight') : t('topbar.switchToDark');

  const qualityStateDotClass = qualityCheckState === 'valid'
    ? 'bg-emerald-500'
    : qualityCheckState === 'errors'
      ? 'bg-red-500'
      : qualityCheckState === 'stale'
        ? 'bg-amber-500'
        : 'bg-slate-400';

  const qualityButtonContent = (
    <>
      <CheckCircle className="size-4" aria-hidden="true" />
      <span className={showXlLabels !== undefined ? (showXlLabels ? '' : 'hidden') : 'hidden xl:inline'}>{t('topbar.quality.title')}</span>
      {qualityStateLabel && (
        <span
          aria-hidden="true"
          className="hidden items-center gap-1 rounded-full border border-border/60 bg-muted/50 px-2 py-0.5 text-[10px] font-medium xl:inline-flex"
        >
          <span className={`size-1.5 rounded-full ${qualityStateDotClass}`} />
          <span>{qualityStateLabel}</span>
        </span>
      )}
    </>
  );

  return (
    <>
      {showAgentVariantSelector && (
        <div className="hidden min-w-0 shrink items-center gap-1.5 xl:flex 2xl:gap-2">
          <span className="ui-kicker hidden 2xl:inline">{t('topbar.variant')}</span>
          <Select
            value={activeAgentVariantId || BASE_AGENT_VARIANT}
            onValueChange={(value) => onAgentVariantChange?.(value === BASE_AGENT_VARIANT ? '' : value)}
          >
            <SelectTrigger
              className="h-9 w-[180px] min-w-0 shrink px-2 text-sm transition-colors hover:border-brand/30 2xl:w-[210px] 2xl:px-3"
              aria-label={t('topbar.selectAgentVariant')}
              title={activeVariantLabel}
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={BASE_AGENT_VARIANT}>{t('topbar.baseAgentModel')}</SelectItem>
              {(agentVariantOptions ?? []).map((option) => (
                <SelectItem key={option.id} value={option.id} title={option.description}>
                  {option.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      )}

      {showQualityCheck && !onSemanticCheck && (
        <HeaderTooltip label={qualityLabel} hideFrom="2xl">
          <Button
            variant="ghost"
            size="sm"
            className={`gap-2 ${outlineButtonClass}`}
            onClick={() => {
              void onQualityCheck();
            }}
            aria-label={qualityLabel}
          >
            {qualityButtonContent}
          </Button>
        </HeaderTooltip>
      )}

      {showQualityCheck && onSemanticCheck && (
        <DropdownMenu>
          <HeaderTooltip label={qualityLabel} hideFrom="2xl">
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="sm" className={`gap-2 ${outlineButtonClass}`} aria-label={qualityLabel}>
                {qualityButtonContent}
                <ChevronDown className="hidden size-3 opacity-50 2xl:block" aria-hidden="true" />
              </Button>
            </DropdownMenuTrigger>
          </HeaderTooltip>
          <DropdownMenuContent align="end" className="min-w-[170px]">
            <DropdownMenuItem onSelect={() => void onQualityCheck()}>
              {t('topbar.quality.syntacticCheck')}
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => void onSemanticCheck()}>
              {t('topbar.quality.semanticCheck')}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      )}

      <WhatsNewMenu outlineButtonClass={outlineButtonClass} onSwitchDiagramType={onSwitchDiagramType} />

      <HeaderTooltip label={themeLabel}>
        <Button
          variant="ghost"
          size="sm"
          className={`hidden sm:inline-flex ${outlineButtonClass} px-2.5`}
          onClick={onToggleTheme}
          aria-label={themeLabel}
        >
          {isDarkTheme ? <Sun className="size-4" aria-hidden="true" /> : <Moon className="size-4" aria-hidden="true" />}
        </Button>
      </HeaderTooltip>

      {isAuthenticated && !hasStarred && (
        <HeaderTooltip label={t('topbar.starBesser')}>
          <Button
            variant="ghost"
            size="sm"
            className={`hidden gap-1.5 sm:inline-flex ${outlineButtonClass}`}
            onClick={onToggleStar}
            disabled={starLoading}
            aria-label={t('topbar.starBesser')}
          >
            <Star className="size-4" aria-hidden="true" />
            <span className="hidden 2xl:inline">{t('topbar.star')}</span>
          </Button>
        </HeaderTooltip>
      )}

      {/* A BESSER Lab change is not a project linked to a repository of its own: its work goes to BESSER's. */}
      {!LAB_BUILD && (
      <GitHubMenu
        outlineButtonClass={outlineButtonClass}
        isAuthenticated={isAuthenticated}
        username={username}
        githubLoading={githubLoading}
        onLogin={onGitHubLogin}
        onLogout={onGitHubLogout}
        onRepoOpened={onRepoOpened}
      />
      )}
    </>
  );
};

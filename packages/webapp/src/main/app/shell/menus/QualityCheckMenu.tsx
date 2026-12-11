import React from 'react';
import { useTranslation } from 'react-i18next';
import { CheckCircle, ChevronDown, ListChecks, ScanSearch } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import type { QualityCheckResult, QualityCheckState } from '../../../shared/types/quality-check';
import { HeaderTooltip } from './HeaderTooltip';

interface QualityCheckMenuProps {
  outlineButtonClass: string;
  qualityCheckState?: QualityCheckState;
  /** When provided, JS overrides the xl CSS breakpoint for text label visibility. */
  showXlLabels?: boolean;
  onQualityCheck: () => Promise<QualityCheckResult>;
  /** When set, the button opens a menu with the syntactic and semantic checks. */
  onSemanticCheck?: () => Promise<void>;
}

/** Top-bar Quality check: one button, or a menu when a semantic check is offered too. */
export const QualityCheckMenu: React.FC<QualityCheckMenuProps> = ({
  outlineButtonClass,
  qualityCheckState,
  showXlLabels,
  onQualityCheck,
  onSemanticCheck,
}) => {
  const { t } = useTranslation();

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

  if (!onSemanticCheck) {
    return (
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
    );
  }

  return (
    <DropdownMenu>
      <HeaderTooltip label={qualityLabel} hideFrom="2xl">
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="sm" className={`gap-2 ${outlineButtonClass}`} aria-label={qualityLabel}>
            {qualityButtonContent}
            {/* Same rule as File, Generate, Deploy and Help: a menu shows its chevron from md. */}
            <ChevronDown className="hidden size-3 opacity-50 md:block" aria-hidden="true" />
          </Button>
        </DropdownMenuTrigger>
      </HeaderTooltip>
      <DropdownMenuContent align="end" className="min-w-[170px]">
        <DropdownMenuItem onSelect={() => void onQualityCheck()}>
          <ListChecks className="mr-2 size-4" />
          {t('topbar.quality.syntacticCheck')}
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => void onSemanticCheck()}>
          <ScanSearch className="mr-2 size-4" />
          {t('topbar.quality.semanticCheck')}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
};

/**
 * Over the canvas: the findings of the last quality check. Clicking one selects the elements it is
 * about and centres the canvas on them; a finding whose elements are not on the canvas is listed but
 * cannot be clicked. Opened from the check's summary toast; cleared when the diagram changes.
 */
import React, { useContext, useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { AlertTriangle, Info, X, XCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { BesserEditorContext } from '../../features/editors';
import {
  clearValidationFindings,
  closeValidationFindings,
  useValidationFindings,
  type ValidationFinding,
} from '../../shared/services/validation/validationFindings';
import { stripStatusEmoji } from '../../shared/services/validation/stripStatusEmoji';
import { elementIdsOnCanvas, focusElementsOnCanvas } from '../../shared/utils/elementFocusSignal';
import { track } from '../../shared/services/analytics/events';

const SEVERITY_ICON = {
  error: <XCircle className="mt-0.5 size-4 shrink-0 text-destructive" aria-hidden />,
  warning: <AlertTriangle className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden />,
  info: <Info className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden />,
} satisfies Record<ValidationFinding['severity'], React.ReactNode>;

/** `diagramKey`: the diagram on the canvas; the findings of another one are dropped when it changes. */
export const QualityCheckFindingsPanel: React.FC<{ diagramKey: string | undefined }> = ({ diagramKey }) => {
  const { t } = useTranslation();
  const { editor } = useContext(BesserEditorContext);
  const { findings, open } = useValidationFindings();
  const shownFor = useRef(diagramKey);

  useEffect(() => {
    if (shownFor.current !== diagramKey) clearValidationFindings();
    shownFor.current = diagramKey;
  }, [diagramKey]);

  if (!open) return null;

  const focus = (finding: ValidationFinding, ids: string[]) => {
    if (editor && focusElementsOnCanvas(editor, ids)) {
      track('quality_check_finding_focused', { severity: finding.severity, element_count: ids.length });
    }
  };

  return (
    <aside
      aria-label={t('validation.findings.title')}
      className="absolute bottom-3 right-3 top-3 z-20 flex w-[22rem] max-w-[calc(100%-1.5rem)] flex-col overflow-hidden rounded-xl border border-border bg-background/95 shadow-popover backdrop-blur-sm duration-200 animate-in fade-in-0 slide-in-from-right-2 motion-reduce:animate-none"
    >
      <header className="flex h-11 shrink-0 items-center justify-between gap-2 border-b border-border pl-4 pr-2">
        <h2 className="text-sm font-semibold leading-5 tracking-tight">
          {t('validation.findings.title')}
          <span className="ml-2 font-normal tabular-nums text-muted-foreground">{findings.length}</span>
        </h2>
        <Button
          variant="ghost"
          size="icon-sm"
          className="text-muted-foreground"
          onClick={closeValidationFindings}
          aria-label={t('validation.findings.close')}
        >
          <X />
        </Button>
      </header>
      <ul className="min-h-0 flex-1 space-y-1 overflow-y-auto p-2">
        {findings.map((finding, index) => {
          const ids = editor ? elementIdsOnCanvas(editor, finding.elementIds) : [];
          const clickable = ids.length > 0;
          return (
            <li key={index}>
              <button
                type="button"
                disabled={!clickable}
                title={clickable ? t('validation.findings.showOnCanvas') : t('validation.findings.notOnCanvas')}
                onClick={() => focus(finding, ids)}
                className={cn(
                  'flex w-full items-start gap-2 rounded-lg px-2.5 py-2 text-left text-sm leading-5 transition-colors duration-150 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring/70',
                  clickable ? 'hover:bg-accent focus-visible:bg-accent' : 'cursor-default text-muted-foreground',
                )}
              >
                {SEVERITY_ICON[finding.severity]}
                <span className="sr-only">{t(`validation.findings.severity.${finding.severity}`)}</span>
                <span className="min-w-0 whitespace-pre-line break-words">{stripStatusEmoji(finding.message)}</span>
              </button>
            </li>
          );
        })}
      </ul>
    </aside>
  );
};

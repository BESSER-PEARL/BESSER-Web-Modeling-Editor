import React from 'react';
import { useTranslation } from 'react-i18next';
import type { SourceView } from '../../../shared/traceability/sourceClasses';
import type { SourceImportDeviation } from '../../../shared/types/project';
import { CodeLines } from '../components/CodeLines';
import { DeviationMark, deviationText } from './DeviationMarks';

interface SourceCodePanelProps {
  /** The source behind the selected row, or null when the selection has none. */
  view: SourceView | null;
  /** The import's deviations: those on the shown block's lines are marked in its source. */
  deviations?: SourceImportDeviation[];
}

/**
 * The left of the lineage of an imported model: the source code of the table picked in the source file's card
 * (or of the table the picked class was read from), the part it was read from marked.
 */
export const SourceCodePanel: React.FC<SourceCodePanelProps> = ({ view, deviations }) => {
  const { t } = useTranslation();
  const first = view?.block.startLine ?? 0;
  const last = view?.block.endLine ?? first;
  const onLines = (deviations ?? []).filter((d) => d.line !== null && d.line >= first && d.line <= last);
  const marked = new Set(onLines.map((d) => d.line as number));
  // A column picked in the card points at its own line inside the table's block.
  const focused = new Set<number>();
  if (view && view.focus !== view.block) {
    for (let line = view.focus.startLine ?? 0; line <= (view.focus.endLine ?? 0); line += 1) focused.add(line);
  }
  return (
    <div className="flex min-h-0 flex-col gap-2 overflow-auto rounded-lg border border-border bg-card p-2">
      <h3 className="px-1 text-xs font-semibold uppercase text-muted-foreground">{t('traceability.lineage.source.title')}</h3>
      {view ? (
        <div className="min-h-0 space-y-1">
          <code className="block truncate px-1 text-xs text-muted-foreground">
            {view.file.path}:{view.block.startLine}-{view.block.endLine}
          </code>
          {view.lines ? (
            <div className="overflow-hidden rounded border border-border">
              <CodeLines lines={view.lines} firstLine={first || 1} marked={marked} focused={focused} className="max-h-[60vh]" />
            </div>
          ) : (
            <p className="px-1 text-xs text-muted-foreground">{t('traceability.lineage.source.noContent')}</p>
          )}
          {onLines.length > 0 && (
            <>
              <p className="px-1 pt-1 text-xs font-semibold">{t('traceability.lineage.source.uncovered')}</p>
              <ul className="space-y-0.5 px-1 text-xs">
                {onLines.map((d, i) => (
                  <li key={`${d.code}-${d.line}-${i}`} className="flex items-start gap-1">
                    <DeviationMark count={1} />
                    <span>{t('traceability.lineage.lines', { start: d.line, end: d.line })} · {deviationText(d)}</span>
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
      ) : (
        <p className="px-1 text-xs text-muted-foreground">{t('traceability.lineage.source.pick')}</p>
      )}
    </div>
  );
};

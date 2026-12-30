import React from 'react';
import { useTranslation } from 'react-i18next';
import { AlertTriangle } from 'lucide-react';
import type { SourceImportDeviation } from '../../../shared/types/project';

/** The yellow, filled triangle of a feature not covered yet. The out-of-date mark is an outlined, amber one. */
export const DeviationMark: React.FC<{ count: number; title?: string }> = ({ count, title }) => {
  const { t } = useTranslation();
  const label = t('traceability.lineage.deviationMark', { count });
  return (
    <span className="inline-flex shrink-0 items-center gap-0.5" title={title ?? label}>
      <AlertTriangle className="size-3.5 fill-yellow-300 text-yellow-600" role="img" aria-label={label} />
      {count > 1 && <span className="text-[10px] tabular-nums text-yellow-700 dark:text-yellow-500">{count}</span>}
    </span>
  );
};

/** The text of a feature not covered yet: its code, where it was found and why. */
export const deviationText = (deviation: SourceImportDeviation) =>
  `${deviation.object ? `${deviation.object}: ` : ''}${deviation.message}`;

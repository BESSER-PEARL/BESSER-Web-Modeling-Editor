import React from 'react';
import i18n from '../../i18n';
import { openValidationFindings } from './validationFindings';

/** The result toast of a check with errors or warnings: their counts and a button that opens the findings panel. */
export function ValidationFindingsToast({ errors, warnings }: { errors: number; warnings: number }) {
  const counts = [
    errors > 0 ? i18n.t('validation.findings.errorCount', { count: errors }) : null,
    warnings > 0 ? i18n.t('validation.findings.warningCount', { count: warnings }) : null,
  ].filter(Boolean);
  return (
    <div className="flex flex-col items-start gap-2">
      <span className="font-medium">{i18n.t('validation.findings.summary', { counts: counts.join(', ') })}</span>
      <button
        type="button"
        className="text-sm font-semibold underline underline-offset-2 hover:no-underline"
        onClick={openValidationFindings}
      >
        {i18n.t('validation.findings.showDetails')}
      </button>
    </div>
  );
}

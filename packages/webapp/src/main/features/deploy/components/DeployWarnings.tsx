/**
 * What may not work behind the test link, as the backend wrote it for the
 * user (not translated). A notice, not an error: the app was deployed and runs.
 */
import React from 'react';
import { useTranslation } from 'react-i18next';
import { AlertTriangle, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

export const DeployWarnings: React.FC<{ warnings: string[]; onDismiss?: () => void; className?: string }> = ({
  warnings,
  onDismiss,
  className,
}) => {
  const { t } = useTranslation();
  if (warnings.length === 0) return null;
  return (
    <div role="note" className={cn('flex items-start gap-2 border-warning/30 bg-warning/10 text-warning', className)}>
      <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        {warnings.map((warning) => (
          <p key={warning} className="break-words">
            {warning}
          </p>
        ))}
      </div>
      {onDismiss && (
        <Button
          variant="ghost"
          size="icon"
          className="-my-0.5 size-6 shrink-0 text-warning hover:bg-warning/15 hover:text-warning"
          onClick={onDismiss}
          aria-label={t('deploy.appPreview.dismissWarning')}
        >
          <X className="size-3.5" />
        </Button>
      )}
    </div>
  );
};

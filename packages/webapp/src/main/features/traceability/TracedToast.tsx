import React, { type ReactNode } from 'react';
import { toast, type Id, type ToastOptions } from 'react-toastify';
import i18n from '../../shared/i18n';
import type { TraceabilityTarget } from './navigation';
import { useOpenTraceability } from './navigation';

/** A success message with a "View trace" link into the Traceability page. */
const TracedToastContent: React.FC<{ message: ReactNode; target: TraceabilityTarget; closeToast?: () => void }> = ({
  message, target, closeToast,
}) => {
  const open = useOpenTraceability();
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
      <div>{message}</div>
      <button
        type="button"
        onClick={() => {
          open(target);
          closeToast?.();
        }}
        className="-mx-1.5 shrink-0 rounded px-1.5 py-0.5 text-sm font-medium text-brand-dark underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring dark:text-brand-light"
      >
        {i18n.t('traceability.entry.viewTrace')}
      </button>
    </div>
  );
};

/**
 * The success toast of something that was recorded in the trace (a generation run), with a link to it:
 * `toastTraced(t('generation.toasts.fileDownloaded', { file }), { tab: 'lineage', root: diagramId })`.
 * Rendered inside the router, which the app's toast container is.
 */
export function toastTraced(message: ReactNode, target: TraceabilityTarget, options?: ToastOptions): Id {
  return toast.success(<TracedToastContent message={message} target={target} />, options);
}

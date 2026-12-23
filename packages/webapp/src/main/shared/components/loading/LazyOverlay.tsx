import React, { Suspense } from 'react';
import { toast } from 'react-toastify';
import { useTranslation } from 'react-i18next';
import { EditorErrorBoundary } from '../error-handling/ErrorBoundary';

/**
 * Loads a lazy dialog or widget that sits beside the editor. When its file cannot be fetched, it is left out and the
 * user is told; without this boundary the error replaces the whole editor.
 */
export const LazyOverlay: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { t } = useTranslation();
  return (
    <EditorErrorBoundary
      fallback={<></>}
      onError={() =>
        toast.error(
          t('shared.errorBoundary.overlayFailed', {
            defaultValue: 'A part of the editor could not be opened. Reload the page to try again.',
          }),
          { toastId: 'lazy-overlay-failed', autoClose: false },
        )
      }
    >
      <Suspense fallback={null}>{children}</Suspense>
    </EditorErrorBoundary>
  );
};

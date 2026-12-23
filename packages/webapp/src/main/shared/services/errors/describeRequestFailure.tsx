import React, { type ReactNode } from 'react';
import { toast, type Id } from 'react-toastify';
import i18n from '../../i18n';
import { ApiError } from '../../api/api-client';
import { describeNetworkError, isNetworkError } from '../../utils/describeNetworkError';

interface FailureMessageProps {
  /** What happened and what to do, already translated. */
  message: string;
  /** The technical text (the server's answer, an exception), shown only when the user opens "Details". */
  details: string;
  /** Given by react-toastify to the content of a toast. */
  toastProps?: { toastId?: Id };
}

/** The content of an error toast whose technical text stays folded under "Details". */
export function FailureMessage({ message, details, toastProps }: FailureMessageProps) {
  /**
   * The toast closes on a click and is dragged with the mouse, and an open dialog closes on a press outside it:
   * none of that may happen while reading the details.
   */
  const keepOpen = (event: React.SyntheticEvent) => event.stopPropagation();
  const stopTimer = (event: React.SyntheticEvent<HTMLDetailsElement>) => {
    if (event.currentTarget.open && toastProps?.toastId !== undefined) toast.update(toastProps.toastId, { autoClose: false });
  };
  return (
    <div className="flex flex-col gap-1.5">
      <span>{message}</span>
      <details
        className="text-sm"
        onClick={keepOpen}
        onPointerDown={keepOpen}
        onMouseDown={keepOpen}
        onTouchStart={keepOpen}
        onToggle={stopTimer}
      >
        <summary className="w-fit cursor-pointer text-muted-foreground hover:text-foreground">
          {i18n.t('errors.request.details')}
        </summary>
        <p className="mt-1.5 max-h-40 select-text overflow-auto whitespace-pre-wrap rounded-md bg-muted px-2 py-1.5 font-mono text-xs [overflow-wrap:anywhere]">
          {details}
        </p>
      </details>
    </div>
  );
}

/** What an answer of the server means for the user, by its HTTP status. */
function messageForStatus(status: number | undefined): string {
  switch (status) {
    // The backend read the request and says what is wrong with the model or the settings.
    case 400:
    case 422:
      return i18n.t('errors.request.rejected');
    case 413:
      return i18n.t('errors.request.tooLarge');
    case 429:
      return i18n.t('errors.request.tooMany');
    default:
      return status !== undefined && status >= 400 && status < 500
        ? i18n.t('errors.request.refused')
        : i18n.t('errors.request.server');
  }
}

/** What a failed request means for the user and what to do next. The server's own text goes under "Details". */
export function describeRequestFailure(error: unknown): ReactNode {
  if (error instanceof DOMException && (error.name === 'TimeoutError' || error.name === 'AbortError')) {
    return i18n.t('errors.request.timeout');
  }
  if (isNetworkError(error)) return describeNetworkError(error);
  const status = error instanceof ApiError ? error.status : undefined;
  const text = error instanceof ApiError ? error.detail : String((error as Error | undefined)?.message ?? error);
  return <FailureMessage message={messageForStatus(status)} details={text || `HTTP ${status}`} />;
}

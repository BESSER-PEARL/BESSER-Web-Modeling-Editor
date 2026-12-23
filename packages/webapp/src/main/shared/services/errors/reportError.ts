import { isValidElement } from 'react';
import { toast, type Id, type ToastContent, type ToastOptions } from 'react-toastify';
import { getSentry } from '../analytics/lazy-analytics';
import { errorProperties, track } from '../analytics/events';
import { ApiError } from '../../api/api-client';
import { SseHttpError } from '../../api/sseClient';
import { describeNetworkError, isNetworkError } from '../../utils/describeNetworkError';
import { describeRequestFailure, FailureMessage } from './describeRequestFailure';

export interface ReportErrorOptions extends ToastOptions {
  /** The caught error. Sent to Sentry when the user consented to analytics; never shown. */
  error?: unknown;
  /** A toast already showing (e.g. `toast.loading`) to turn into the error toast instead of opening one. */
  updateToast?: Id;
}

/** Offline/aborted/timed-out requests and 4xx answers are expected, not bugs: toast only. */
function isReportable(error: unknown): boolean {
  if (isNetworkError(error)) return false;
  if ((error instanceof ApiError || error instanceof SseHttpError) && error.status < 500) return false;
  return true;
}

/** A caller's text for a response without an explanation. It says nothing to a user. */
const BARE_STATUS = /^HTTP error! status: \d+$/;

/** Long enough to read the message and open its details. */
const DETAILS_AUTO_CLOSE_MS = 12000;

/**
 * The message to show: plain words instead of the browser's own ("Failed to fetch") or a bare HTTP status, when that
 * is all the caller passed on. Any other message is the caller's and stays as it is.
 */
function plainMessage(message: ToastContent, error: unknown): ToastContent {
  if (typeof message !== 'string' || error === undefined) return message;
  const isBrowserText = isNetworkError(error) && message === (error as Error).message;
  return isBrowserText || BARE_STATUS.test(message) ? describeRequestFailure(error) : message;
}

/**
 * The one way to tell the user an operation failed: an error toast, plus the
 * caught `error` to Sentry (scrubbed, and only with analytics consent). Pass text
 * already translated, like any other toast. It does not log: developer
 * diagnostics stay `console.*` at the call site.
 */
export function reportError(rawMessage: ToastContent, options: ReportErrorOptions = {}): Id {
  const { error, updateToast, ...callerOptions } = options;
  const message = plainMessage(rawMessage, error);
  const hasDetails = isValidElement(message) && message.type === FailureMessage;
  const toastOptions: ToastOptions = hasDetails ? { autoClose: DETAILS_AUTO_CLOSE_MS, ...callerOptions } : callerOptions;
  track('error_shown', errorProperties(error));
  if (error !== undefined && isReportable(error)) {
    getSentry()?.captureException(error, { tags: { handled: 'reportError' } });
  }
  if (updateToast !== undefined) {
    // A loading toast has no close button, and open details stop the timer: without one the toast could not be closed.
    toast.update(updateToast, { render: message, type: 'error', ...(hasDetails && { closeButton: true }), ...toastOptions });
    return updateToast;
  }
  return Object.keys(toastOptions).length > 0 ? toast.error(message, toastOptions) : toast.error(message);
}

/**
 * `.catch()` handler for a fire-and-forget promise: logs, then reports
 * "<context> failed: <detail>".
 */
export function notifyError(context: string) {
  return (error: unknown): void => {
    console.error(`[${context}]`, error);
    reportError(`${context} failed: ${describeNetworkError(error)}`, { error });
  };
}

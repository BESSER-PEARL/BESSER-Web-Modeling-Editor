/**
 * Global confirmation service for use in non-React code (e.g., GrapesJS commands,
 * vanilla DOM event handlers). A React component must subscribe via
 * `setGlobalConfirmHandler()` to actually display the dialog.
 *
 * Usage from imperative code:
 *   import { globalConfirm } from '../../services/confirm/globalConfirm';
 *   const ok = await globalConfirm({ title: 'Delete?', description: '...' });
 */

export interface GlobalConfirmOptions {
  title: string;
  description: string;
  confirmLabel?: string;
  cancelLabel?: string;
  variant?: 'danger' | 'default';
  /** Aborting it closes the dialog as a cancel (resolves false). */
  signal?: AbortSignal;
  /** A notice, not a question: only the confirm button (labelled OK by default). */
  alert?: boolean;
  /**
   * Both buttons lose something: only a click on one of them answers. Escape and a click outside do nothing, and the
   * question comes back after a newer dialog.
   */
  needsAnswer?: boolean;
}

export interface GlobalPromptOptions {
  title: string;
  description?: string;
  /** Text already in the field, selected so that typing replaces it. */
  value?: string;
  confirmLabel?: string;
}

type ConfirmHandler = (options: GlobalConfirmOptions) => Promise<boolean>;
type PromptHandler = (options: GlobalPromptOptions) => Promise<string | null>;

let handler: ConfirmHandler | null = null;
let promptHandler: PromptHandler | null = null;

/**
 * Register the React-side handler that will display the confirm dialog.
 * Called once from the provider component.
 */
export function setGlobalConfirmHandler(fn: ConfirmHandler | null, promptFn: PromptHandler | null = null): void {
  handler = fn;
  promptHandler = promptFn;
}

/**
 * Show a confirmation dialog from non-React code.
 * Falls back to `window.confirm()` if no React handler is registered.
 */
export function globalConfirm(options: GlobalConfirmOptions): Promise<boolean> {
  if (handler) {
    return handler(options);
  }
  // Fallback: should never happen in practice, but provides safety
  return Promise.resolve(window.confirm(`${options.title}\n\n${options.description}`));
}

/**
 * The dialog replacement for `window.alert()`. Resolves when it is closed;
 * unlike `alert()` it does not block, so await it if code must wait.
 */
export function globalAlert(options: { title: string; description?: string; confirmLabel?: string }): Promise<void> {
  if (handler) {
    return handler({ description: '', ...options, alert: true }).then(() => undefined);
  }
  // eslint-disable-next-line no-restricted-syntax -- same fallback as globalConfirm
  window.alert(options.description ? `${options.title}\n\n${options.description}` : options.title);
  return Promise.resolve();
}

/** The dialog replacement for `window.prompt()`: the text, or null when it is cancelled. */
export function globalPrompt(options: GlobalPromptOptions): Promise<string | null> {
  if (promptHandler) return promptHandler(options);
  // eslint-disable-next-line no-restricted-syntax -- same fallback as globalConfirm
  return Promise.resolve(window.prompt(options.description ?? options.title, options.value));
}

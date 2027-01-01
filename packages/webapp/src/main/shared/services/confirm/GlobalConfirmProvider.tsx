import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { Input } from '@/components/ui/input';
import { GlobalConfirmOptions, GlobalPromptOptions, setGlobalConfirmHandler } from './globalConfirm';

interface DialogState extends GlobalConfirmOptions {
  open: boolean;
  /** Set for a prompt: what the text field starts with. */
  value?: string;
}

const defaultState: DialogState = {
  open: false,
  title: '',
  description: '',
  confirmLabel: 'Confirm',
  cancelLabel: 'Cancel',
  variant: 'default',
  alert: false,
};

/**
 * Mount this component once near the root of the application so that
 * `globalConfirm()` calls from non-React code (GrapesJS commands, vanilla DOM
 * handlers, etc.) are rendered as proper modal dialogs.
 */
export const GlobalConfirmProvider: React.FC = () => {
  const { t } = useTranslation();
  const [state, setState] = useState<DialogState>(defaultState);
  const resolveRef = useRef<((value: boolean) => void) | null>(null);
  // Shows the open question again, when it needs an answer; and those a newer dialog covers.
  const askAgainRef = useRef<(() => void) | null>(null);
  const coveredRef = useRef<(() => void)[]>([]);
  const textRef = useRef('');

  const close = useCallback((value: boolean) => {
    const resolve = resolveRef.current;
    resolveRef.current = null;
    askAgainRef.current = null;
    setState(defaultState);
    coveredRef.current.pop()?.();
    resolve?.(value);
  }, []);

  const handleRequest = useCallback((options: GlobalConfirmOptions & { value?: string }): Promise<boolean> => {
    return new Promise<boolean>((resolve) => {
      // One dialog at a time: a newer request cancels the open one instead of
      // leaving its caller waiting forever, or covers it when it needs an answer.
      if (askAgainRef.current) coveredRef.current.push(askAgainRef.current);
      else resolveRef.current?.(false);
      resolveRef.current = resolve;
      askAgainRef.current = null;
      if (options.signal) {
        const cancel = () => {
          if (resolveRef.current === resolve) close(false);
        };
        if (options.signal.aborted) return cancel();
        options.signal.addEventListener('abort', cancel, { once: true });
      }
      const show = () => {
        resolveRef.current = resolve;
        askAgainRef.current = options.needsAnswer ? show : null;
        setState(shown);
      };
      const shown: DialogState = {
        open: true,
        title: options.title,
        description: options.description,
        confirmLabel: options.confirmLabel ?? t(options.alert ? 'common.ok' : 'common.confirm'),
        cancelLabel: options.cancelLabel ?? t('common.cancel'),
        variant: options.variant ?? 'default',
        alert: options.alert ?? false,
        value: options.value,
        needsAnswer: options.needsAnswer,
      };
      show();
    });
  }, [close, t]);

  // The confirm dialog with a text field.
  const handlePrompt = useCallback(async (options: GlobalPromptOptions): Promise<string | null> => {
    textRef.current = options.value ?? '';
    const confirmed = await handleRequest({ description: '', confirmLabel: t('common.ok'), ...options, value: textRef.current });
    return confirmed ? textRef.current : null;
  }, [handleRequest, t]);

  useEffect(() => {
    setGlobalConfirmHandler(handleRequest, handlePrompt);
    return () => setGlobalConfirmHandler(null);
  }, [handleRequest, handlePrompt]);

  const handleConfirm = useCallback(() => close(true), [close]);
  const handleCancel = useCallback(() => close(false), [close]);
  // Escape calls it twice: the second time a question may be back that the first one uncovered.
  const handleDismiss = useCallback(() => {
    if (!askAgainRef.current) close(false);
  }, [close]);

  return (
    <ConfirmDialog
      key={state.needsAnswer ? 'question' : 'dialog'}
      open={state.open}
      title={state.title}
      description={state.description}
      confirmLabel={state.confirmLabel}
      cancelLabel={state.cancelLabel}
      variant={state.variant}
      hideCancel={state.alert}
      onConfirm={handleConfirm}
      onCancel={handleCancel}
      onDismiss={handleDismiss}
      focusesNoButton={state.needsAnswer}
    >
      {state.value !== undefined && (
        <Input
          autoFocus
          aria-label={state.title}
          className="mt-4"
          defaultValue={state.value}
          onChange={(event) => {
            textRef.current = event.target.value;
          }}
          onFocus={(event) => event.target.select()}
          onKeyDown={(event) => {
            if (event.key === 'Enter') handleConfirm();
          }}
        />
      )}
    </ConfirmDialog>
  );
};

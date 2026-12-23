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
  const textRef = useRef('');

  const handleRequest = useCallback((options: GlobalConfirmOptions & { value?: string }): Promise<boolean> => {
    return new Promise<boolean>((resolve) => {
      // One dialog at a time: a newer request cancels the open one instead of
      // leaving its caller waiting forever.
      resolveRef.current?.(false);
      resolveRef.current = resolve;
      if (options.signal) {
        const cancel = () => {
          if (resolveRef.current !== resolve) return;
          resolveRef.current = null;
          setState(defaultState);
          resolve(false);
        };
        if (options.signal.aborted) return cancel();
        options.signal.addEventListener('abort', cancel, { once: true });
      }
      setState({
        open: true,
        title: options.title,
        description: options.description,
        confirmLabel: options.confirmLabel ?? t(options.alert ? 'common.ok' : 'common.confirm'),
        cancelLabel: options.cancelLabel ?? t('common.cancel'),
        variant: options.variant ?? 'default',
        alert: options.alert ?? false,
        value: options.value,
      });
    });
  }, [t]);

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

  const handleConfirm = useCallback(() => {
    setState(defaultState);
    resolveRef.current?.(true);
    resolveRef.current = null;
  }, []);

  const handleCancel = useCallback(() => {
    setState(defaultState);
    resolveRef.current?.(false);
    resolveRef.current = null;
  }, []);

  return (
    <ConfirmDialog
      open={state.open}
      title={state.title}
      description={state.description}
      confirmLabel={state.confirmLabel}
      cancelLabel={state.cancelLabel}
      variant={state.variant}
      hideCancel={state.alert}
      onConfirm={handleConfirm}
      onCancel={handleCancel}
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

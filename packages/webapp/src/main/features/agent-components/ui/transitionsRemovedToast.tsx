import React from 'react';
import { toast, type Id } from 'react-toastify';
import { Button } from '@/components/ui/button';
import i18n from '../../../shared/i18n';

/** Twice the default toast lifetime: there is something to read and to decide. */
const AUTO_CLOSE_MS = 10000;

/** Name the transitions that went with their intent, with a button that brings all of it back. */
export const showTransitionsRemoved = (transitions: string[], onUndo: () => void): Id =>
  toast.warning(
    ({ closeToast }) => (
      <div className="flex flex-col items-start gap-2">
        <p>{i18n.t('assistant.edit.transitionsRemoved', { transitions: transitions.join(', ') })}</p>
        <Button
          size="xs"
          variant="outline"
          onClick={() => {
            onUndo();
            closeToast?.();
          }}
        >
          {i18n.t('agentComponents.undo')}
        </Button>
      </div>
    ),
    { autoClose: AUTO_CLOSE_MS },
  );

export const dismissUndoToasts = (ids: Id[]): void => ids.forEach((id) => toast.dismiss(id));

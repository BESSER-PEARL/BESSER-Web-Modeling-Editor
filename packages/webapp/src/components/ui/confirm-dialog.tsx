import * as React from 'react';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import { cn } from '@/lib/utils';
import { Button } from './button';
import { DialogContentBase, DialogFooter, DialogOverlay, dialogContentBaseClass } from './dialog';

export interface ConfirmDialogProps {
  open: boolean;
  onConfirm: () => void;
  onCancel: () => void;
  /** Escape or a click outside; the same as Cancel by default. */
  onDismiss?: () => void;
  /** For a question that comes up by itself: a key typed at that moment must not press a button. */
  focusesNoButton?: boolean;
  title: string;
  description: string;
  confirmLabel?: string;
  cancelLabel?: string;
  variant?: 'danger' | 'default';
  /** Only the confirm button, for a notice. */
  hideCancel?: boolean;
  /** Between the text and the buttons, for example an input. */
  children?: React.ReactNode;
}

export const ConfirmDialog: React.FC<ConfirmDialogProps> = ({
  open,
  onConfirm,
  onCancel,
  onDismiss = onCancel,
  focusesNoButton = false,
  title,
  description,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  variant = 'default',
  hideCancel = false,
  children,
}) => {
  return (
    <DialogPrimitive.Root open={open} onOpenChange={(nextOpen) => { if (!nextOpen) onDismiss(); }}>
      <DialogPrimitive.Portal>
        <DialogOverlay />
        <DialogContentBase
          className={cn(dialogContentBaseClass, 'max-w-md', focusesNoButton && 'focus-visible:outline-none')}
          onEscapeKeyDown={onDismiss}
          onOpenAutoFocus={(event) => {
            if (!focusesNoButton) return;
            event.preventDefault();
            (event.currentTarget as HTMLElement).focus();
          }}
        >
          <div className="flex flex-col gap-2">
            <DialogPrimitive.Title className="text-lg font-semibold leading-none tracking-tight">
              {title}
            </DialogPrimitive.Title>
            <DialogPrimitive.Description className="whitespace-pre-line text-sm text-muted-foreground">
              {description}
            </DialogPrimitive.Description>
          </div>
          {children}

          <DialogFooter className="mt-6">
            {!hideCancel && (
              <Button variant="outline" onClick={onCancel}>
                {cancelLabel}
              </Button>
            )}
            <Button
              variant={variant === 'danger' ? 'destructive' : 'default'}
              onClick={onConfirm}
            >
              {confirmLabel}
            </Button>
          </DialogFooter>
        </DialogContentBase>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
};

import * as React from 'react';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import { X } from 'lucide-react';
import { cn } from '@/lib/utils';

const Dialog = DialogPrimitive.Root;
const DialogTrigger = DialogPrimitive.Trigger;
const DialogPortal = DialogPrimitive.Portal;
const DialogClose = DialogPrimitive.Close;

const DialogOverlay = React.forwardRef<React.ElementRef<typeof DialogPrimitive.Overlay>, React.ComponentPropsWithoutRef<typeof DialogPrimitive.Overlay>>(({ className, ...props }, ref) => (
  <DialogPrimitive.Overlay
    ref={ref}
    className={cn('fixed inset-0 z-50 bg-black/40 backdrop-blur-[6px] data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=open]:fade-in-0 data-[state=closed]:fade-out-0', className)}
    {...props}
  />
));
DialogOverlay.displayName = DialogPrimitive.Overlay.displayName;

/** Shared surface + enter/exit motion for dialog content (also used by ConfirmDialog). */
const dialogContentBaseClass =
  'fixed left-[50%] top-[50%] z-50 w-full translate-x-[-50%] translate-y-[-50%] max-h-[calc(100dvh-2rem)] overflow-y-auto overscroll-contain border border-border/50 bg-background p-6 shadow-[0_24px_64px_-16px_hsl(var(--shadow-color)/calc(var(--shadow-strength)*0.15))] duration-200 ease-[cubic-bezier(0.23,1,0.32,1)] data-[state=closed]:duration-150 data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=open]:fade-in-0 data-[state=open]:zoom-in-[0.97] data-[state=closed]:fade-out-0 data-[state=closed]:zoom-out-[0.97] sm:rounded-2xl';

/** What opened a dialog: the focused element, or the button of the menu it sits in, since a menu item is gone by the time the dialog closes. */
const dialogOpener = (): HTMLElement | null => {
  let opener = document.activeElement;
  for (let menu = opener?.closest('[role="menu"]'); menu; menu = opener?.closest('[role="menu"]')) {
    opener = document.getElementById(menu.getAttribute('aria-labelledby') ?? '');
  }
  return opener instanceof HTMLElement && opener !== document.body ? opener : null;
};

/** Radix returns the focus to a `DialogTrigger` only: this returns it to what opened a dialog that is opened from state. */
const DialogContentBase = React.forwardRef<React.ElementRef<typeof DialogPrimitive.Content>, React.ComponentPropsWithoutRef<typeof DialogPrimitive.Content>>(({ onCloseAutoFocus, ...props }, ref) => {
  // Mounted by the portal when the dialog opens, before the menu closes or the dialog takes the focus.
  const [opener] = React.useState(dialogOpener);
  return (
    <DialogPrimitive.Content
      ref={ref}
      {...props}
      onCloseAutoFocus={(event) => {
        onCloseAutoFocus?.(event);
        if (event.defaultPrevented || !opener?.isConnected) return;
        // The confirmed action may have moved the focus already, e.g. to the assistant's prompt.
        const focused = document.activeElement;
        if (focused && focused !== document.body && !(event.currentTarget as Node).contains(focused)) return;
        event.preventDefault();
        opener.focus();
      }}
    />
  );
});
DialogContentBase.displayName = 'DialogContentBase';

const DialogContent = React.forwardRef<React.ElementRef<typeof DialogPrimitive.Content>, React.ComponentPropsWithoutRef<typeof DialogPrimitive.Content>>(({ className, children, ...props }, ref) => (
  <DialogPortal>
    <DialogOverlay />
    <DialogContentBase
      ref={ref}
      className={cn(
        dialogContentBaseClass,
        'grid grid-cols-[minmax(0,1fr)] max-w-3xl gap-4',
        className,
      )}
      {...props}
    >
      {children}
      <DialogPrimitive.Close className="absolute right-4 top-4 rounded-lg p-1 opacity-50 transition-[background-color,opacity] hover:bg-muted hover:opacity-100 focus-visible:opacity-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:pointer-events-none">
        <X className="h-4 w-4" />
        <span className="sr-only">Close</span>
      </DialogPrimitive.Close>
    </DialogContentBase>
  </DialogPortal>
));
DialogContent.displayName = DialogPrimitive.Content.displayName;

const DialogHeader = ({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) => (
  <div className={cn('flex flex-col space-y-1.5 text-center sm:text-left', className)} {...props} />
);
DialogHeader.displayName = 'DialogHeader';

const DialogFooter = ({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) => (
  <div className={cn('flex flex-col-reverse gap-2 sm:flex-row sm:justify-end', className)} {...props} />
);
DialogFooter.displayName = 'DialogFooter';

/** Serif title for hub-level dialogs (project hub, export, templates, feedback, credentials). */
const dialogDisplayTitleClass = 'font-display text-2xl font-normal tracking-tight';

const DialogTitle = React.forwardRef<React.ElementRef<typeof DialogPrimitive.Title>, React.ComponentPropsWithoutRef<typeof DialogPrimitive.Title>>(({ className, ...props }, ref) => (
  <DialogPrimitive.Title
    ref={ref}
    // Instrument Serif is loaded at 400 only, so a display title never takes the semibold default.
    className={cn('text-lg leading-none tracking-tight', className?.includes('font-display') ? 'font-normal' : 'font-semibold', className)}
    {...props}
  />
));
DialogTitle.displayName = DialogPrimitive.Title.displayName;

const DialogDescription = React.forwardRef<React.ElementRef<typeof DialogPrimitive.Description>, React.ComponentPropsWithoutRef<typeof DialogPrimitive.Description>>(({ className, ...props }, ref) => (
  <DialogPrimitive.Description ref={ref} className={cn('text-sm text-muted-foreground', className)} {...props} />
));
DialogDescription.displayName = DialogPrimitive.Description.displayName;

export { dialogContentBaseClass, dialogDisplayTitleClass, Dialog, DialogPortal, DialogOverlay, DialogClose, DialogTrigger, DialogContentBase, DialogContent, DialogHeader, DialogFooter, DialogTitle, DialogDescription };

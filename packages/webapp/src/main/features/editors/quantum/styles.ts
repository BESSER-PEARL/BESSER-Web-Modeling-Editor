import React from 'react';
import { cn } from '@/lib/utils';
import { Z_INDEX } from '../../../shared/constants/z-index';

/* -------------------------------------------------------------------------- */
/*  Prop interfaces (kept identical so consuming code never breaks)           */
/* -------------------------------------------------------------------------- */

interface SaveStatusProps extends React.HTMLAttributes<HTMLDivElement> {
  $status: 'saved' | 'saving' | 'error';
}

interface ToolbarButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  $variant?: 'primary' | 'secondary' | 'success' | 'info';
}

interface UndoRedoButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  $disabled?: boolean;
}

interface DragGhostProps extends React.HTMLAttributes<HTMLDivElement> {
  $x: number;
  $y: number;
  $offsetX: number;
  $offsetY: number;
}

interface DropdownButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  $isOpen?: boolean;
}

interface DropdownMenuProps extends React.HTMLAttributes<HTMLDivElement> {
  $isOpen: boolean;
}

interface DropdownOverlayProps extends React.HTMLAttributes<HTMLDivElement> {
  $isOpen: boolean;
}

/* -------------------------------------------------------------------------- */
/*  Helper: map variant / status values to colours                            */
/* -------------------------------------------------------------------------- */

const STATUS_COLORS: Record<string, string> = {
  saved: 'var(--success)',
  saving: 'var(--muted-foreground)',
  error: 'var(--destructive)',
};

/* -------------------------------------------------------------------------- */
/*  Components                                                                */
/* -------------------------------------------------------------------------- */

export const EditorContainer = React.forwardRef<HTMLDivElement, React.HTMLAttributes<HTMLDivElement>>(
  ({ className, ...props }, ref) =>
    React.createElement('div', {
      ref,
      className: cn(
        'flex flex-col h-full w-full font-sans',
        // The editor's chrome uses the app's one accent (teal) instead of the quantum sky blue.
        '[--quantum-editor-primary:var(--brand)] [--quantum-editor-primary-soft:color-mix(in_srgb,var(--brand)_18%,transparent)] [--quantum-editor-hover:color-mix(in_srgb,var(--brand)_10%,transparent)]',
        'bg-(--quantum-editor-bg,#ffffff)',
        'text-(--quantum-editor-text,#0f172a)',
        className,
      ),
      ...props,
    }),
);
EditorContainer.displayName = 'EditorContainer';

export const Toolbar = React.forwardRef<HTMLDivElement, React.HTMLAttributes<HTMLDivElement>>(
  ({ className, ...props }, ref) =>
    React.createElement('div', {
      ref,
      className: cn('flex h-11 items-center gap-2 px-3', 'bg-card', 'border-b border-border', className),
      ...props,
    }),
);
Toolbar.displayName = 'Toolbar';

export const Workspace = React.forwardRef<HTMLDivElement, React.HTMLAttributes<HTMLDivElement>>(
  ({ className, ...props }, ref) =>
    React.createElement('div', {
      ref,
      className: cn('flex flex-1 overflow-hidden', className),
      ...props,
    }),
);
Workspace.displayName = 'Workspace';

export const PaletteContainer = React.forwardRef<HTMLDivElement, React.HTMLAttributes<HTMLDivElement>>(
  ({ className, ...props }, ref) =>
    React.createElement('div', {
      ref,
      className: cn(
        'w-[250px] overflow-y-auto',
        'bg-(--besser-background,#ffffff)',
        'border-r border-border',
        className,
      ),
      ...props,
    }),
);
PaletteContainer.displayName = 'PaletteContainer';

export const CircuitContainer = React.forwardRef<HTMLDivElement, React.HTMLAttributes<HTMLDivElement>>(
  ({ className, ...props }, ref) =>
    React.createElement('div', {
      ref,
      className: cn('flex-1 overflow-auto p-5 relative', 'bg-(--quantum-editor-bg,#ffffff)', className),
      ...props,
    }),
);
CircuitContainer.displayName = 'CircuitContainer';

export const SaveStatus = React.forwardRef<HTMLDivElement, SaveStatusProps>(
  ({ $status, className, style, ...props }, ref) =>
    React.createElement('div', {
      ref,
      className: cn('flex items-center gap-1.5 px-2 text-xs font-medium', className),
      style: { color: STATUS_COLORS[$status], ...style },
      ...props,
    }),
);
SaveStatus.displayName = 'SaveStatus';

export const ToolbarButton = React.forwardRef<HTMLButtonElement, ToolbarButtonProps>(
  ({ $variant, className, style, ...props }, ref) =>
    React.createElement('button', {
      ref,
      className: cn(
        'inline-flex h-7 items-center gap-1.5 rounded-lg border px-2.5 text-sm font-medium cursor-pointer',
        'transition-colors duration-150 ease-out',
        $variant === 'primary'
          ? 'border-transparent bg-brand text-brand-foreground hover:bg-brand-dark'
          : 'border-input bg-background text-foreground hover:bg-accent',
        'disabled:opacity-50 disabled:cursor-not-allowed',
        className,
      ),
      style,
      ...props,
    }),
);
ToolbarButton.displayName = 'ToolbarButton';

export const UndoRedoButton = React.forwardRef<HTMLButtonElement, UndoRedoButtonProps>(
  ({ $disabled, className, style, ...props }, ref) =>
    React.createElement('button', {
      ref,
      className: cn(
        'inline-flex h-7 items-center rounded-lg px-2.5 text-sm',
        'bg-background text-foreground hover:bg-accent',
        'border border-input',
        className,
      ),
      style: {
        cursor: $disabled ? 'not-allowed' : 'pointer',
        opacity: $disabled ? 0.5 : 1,
        ...style,
      },
      ...props,
    }),
);
UndoRedoButton.displayName = 'UndoRedoButton';

export const DragGhost = React.forwardRef<HTMLDivElement, DragGhostProps>(
  ({ $x, $y, $offsetX, $offsetY, className, style, ...props }, ref) =>
    React.createElement('div', {
      ref,
      className: cn('fixed pointer-events-none', className),
      style: {
        zIndex: Z_INDEX.POPOVER,
        left: $x - $offsetX,
        top: $y - $offsetY,
        ...style,
      },
      ...props,
    }),
);
DragGhost.displayName = 'DragGhost';

export const DropdownContainer = React.forwardRef<HTMLDivElement, React.HTMLAttributes<HTMLDivElement>>(
  ({ className, ...props }, ref) =>
    React.createElement('div', {
      ref,
      className: cn('relative inline-block', className),
      ...props,
    }),
);
DropdownContainer.displayName = 'DropdownContainer';

export const DropdownButton = React.forwardRef<HTMLButtonElement, DropdownButtonProps>(
  ({ $isOpen, className, children, ...props }, ref) =>
    React.createElement(
      'button',
      {
        ref,
        className: cn(
          'inline-flex h-7 items-center gap-1.5 rounded-lg border border-input px-2.5 text-sm font-medium cursor-pointer',
          'bg-background text-foreground hover:bg-accent transition-colors duration-150 ease-out',
          className,
        ),
        ...props,
      },
      children,
      React.createElement(
        'span',
        {
          className: cn('text-3xs inline-block transition-transform duration-200', $isOpen ? 'rotate-180' : 'rotate-0'),
          'aria-hidden': true,
        },
        '\u25BC',
      ),
    ),
);
DropdownButton.displayName = 'DropdownButton';

export const DropdownMenu = React.forwardRef<HTMLDivElement, DropdownMenuProps>(
  ({ $isOpen, className, ...props }, ref) =>
    React.createElement('div', {
      ref,
      className: cn(
        'absolute top-full left-0 min-w-[280px] max-h-[400px] overflow-y-auto rounded-xl mt-1 z-10 p-1',
        'bg-popover text-popover-foreground',
        'border border-border shadow-popover',
        $isOpen ? 'block' : 'hidden',
        className,
      ),
      ...props,
    }),
);
DropdownMenu.displayName = 'DropdownMenu';

export const DropdownCategory = React.forwardRef<HTMLDivElement, React.HTMLAttributes<HTMLDivElement>>(
  ({ className, ...props }, ref) =>
    React.createElement('div', {
      ref,
      className: cn('px-2 pt-2 pb-1 text-2xs font-medium', 'text-muted-foreground', className),
      ...props,
    }),
);
DropdownCategory.displayName = 'DropdownCategory';

export const DropdownItem = React.forwardRef<HTMLButtonElement, React.ButtonHTMLAttributes<HTMLButtonElement>>(
  ({ className, ...props }, ref) =>
    React.createElement('button', {
      ref,
      className: cn(
        'w-full rounded-md px-2 py-1.5 border-none bg-transparent text-left cursor-pointer',
        'flex flex-col gap-0.5',
        'text-popover-foreground',
        'hover:bg-accent',
        className,
      ),
      ...props,
    }),
);
DropdownItem.displayName = 'DropdownItem';

export const DropdownItemTitle = React.forwardRef<HTMLSpanElement, React.HTMLAttributes<HTMLSpanElement>>(
  ({ className, ...props }, ref) =>
    React.createElement('span', {
      ref,
      className: cn('font-medium text-sm', 'text-popover-foreground', className),
      ...props,
    }),
);
DropdownItemTitle.displayName = 'DropdownItemTitle';

export const DropdownItemDescription = React.forwardRef<HTMLSpanElement, React.HTMLAttributes<HTMLSpanElement>>(
  ({ className, ...props }, ref) =>
    React.createElement('span', {
      ref,
      className: cn('text-2xs', 'text-muted-foreground', className),
      ...props,
    }),
);
DropdownItemDescription.displayName = 'DropdownItemDescription';

export const DropdownOverlay = React.forwardRef<HTMLDivElement, DropdownOverlayProps>(
  ({ $isOpen, className, ...props }, ref) =>
    React.createElement('div', {
      ref,
      className: cn('fixed inset-0 z-9', $isOpen ? 'block' : 'hidden', className),
      ...props,
    }),
);
DropdownOverlay.displayName = 'DropdownOverlay';

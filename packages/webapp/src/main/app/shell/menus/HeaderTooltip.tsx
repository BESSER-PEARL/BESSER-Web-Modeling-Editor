import React from 'react';
import { Kbd } from '@/components/ui/kbd';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';

interface HeaderTooltipProps {
  label: string;
  /** Keyboard shortcut shown as key caps after the label, e.g. ['⌘', 'K']. */
  shortcut?: readonly string[];
  /** Breakpoint from which the trigger shows its own text label, so the tooltip is redundant. */
  hideFrom?: 'lg' | 'xl' | '2xl';
  children: React.ReactElement;
}

const HIDE_FROM_CLASS = { lg: 'lg:hidden', xl: 'xl:hidden', '2xl': '2xl:hidden' } as const;

/** Tooltip for icon-only top-bar triggers. Needs the TooltipProvider rendered by WorkspaceShell. */
export const HeaderTooltip: React.FC<HeaderTooltipProps> = ({ label, shortcut, hideFrom, children }) => (
  <Tooltip>
    <TooltipTrigger asChild>{children}</TooltipTrigger>
    <TooltipContent side="bottom" className={hideFrom && !shortcut ? HIDE_FROM_CLASS[hideFrom] : undefined}>
      {label}
      {shortcut && (
        <span className="flex items-center gap-0.5" aria-hidden="true">
          {shortcut.map((key) => (
            <Kbd key={key}>{key}</Kbd>
          ))}
        </span>
      )}
    </TooltipContent>
  </Tooltip>
);

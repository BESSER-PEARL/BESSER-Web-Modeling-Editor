import React from 'react';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';

interface HeaderTooltipProps {
  label: string;
  children: React.ReactElement;
}

/**
 * Tooltip for a top-bar trigger, at every width: whether its text label shows depends on the room
 * the header has (see headerLabels.ts), which a portaled tooltip cannot read.
 * Needs the TooltipProvider rendered by WorkspaceShell.
 */
export const HeaderTooltip: React.FC<HeaderTooltipProps> = ({ label, children }) => (
  <Tooltip>
    <TooltipTrigger asChild>{children}</TooltipTrigger>
    <TooltipContent side="bottom">{label}</TooltipContent>
  </Tooltip>
);

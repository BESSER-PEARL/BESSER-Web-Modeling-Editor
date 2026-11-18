import * as React from 'react';
import { cn } from '@/lib/utils';

/** One key cap, used by the command palette, the shortcuts dialog and in-app hints. */
const Kbd = ({ className, ...props }: React.HTMLAttributes<HTMLElement>) => (
  <kbd
    className={cn(
      'pointer-events-none inline-flex h-5 min-w-5 select-none items-center justify-center gap-0.5 rounded bg-foreground/[0.07] px-1 font-sans text-2xs font-medium leading-none text-muted-foreground',
      className,
    )}
    {...props}
  />
);

export { Kbd };

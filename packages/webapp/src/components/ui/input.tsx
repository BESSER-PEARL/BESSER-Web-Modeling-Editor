import * as React from 'react';
import { cn } from '@/lib/utils';

/**
 * Shared surface for every text-like control (Input, Textarea, SelectTrigger, and native
 * `<select>`s elsewhere). Height is left to the caller. Invalid state keys off `aria-invalid`.
 */
const inputBaseClass =
  'flex w-full rounded-lg border border-input bg-background px-2.5 py-1.5 text-sm shadow-xs ring-offset-background transition-[color,background-color,border-color,box-shadow] duration-150 ease-out placeholder:text-muted-foreground hover:border-muted-foreground/30 focus-visible:border-ring focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring/20 dark:bg-input/30 disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-destructive aria-invalid:ring-destructive/20';

const Input = React.forwardRef<HTMLInputElement, React.ComponentProps<'input'>>(
  ({ className, type, ...props }, ref) => {
    return <input type={type} className={cn(inputBaseClass, 'h-8', className)} ref={ref} {...props} />;
  },
);
Input.displayName = 'Input';

export { Input, inputBaseClass };

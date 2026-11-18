import * as React from 'react';
import { Slot } from '@radix-ui/react-slot';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '@/lib/utils';

const buttonVariants = cva(
  'inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-lg border border-transparent text-sm font-medium transition-[color,background-color,border-color,box-shadow,opacity,transform] duration-150 ease-out focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring/70 focus-visible:ring-offset-1 disabled:pointer-events-none disabled:opacity-50 ring-offset-background [&_svg]:shrink-0 [&_svg:not([class*=size-])]:size-4',
  {
    variants: {
      variant: {
        default:
          'bg-brand text-brand-foreground shadow-xs inset-shadow-control hover:bg-brand-dark active:scale-[0.98]',
        /** Alias of `default`: brand teal is the single primary colour. */
        brand: 'bg-brand text-brand-foreground shadow-xs inset-shadow-control hover:bg-brand-dark active:scale-[0.98]',
        destructive: 'bg-destructive text-destructive-foreground shadow-xs hover:bg-destructive/90 active:scale-[0.98]',
        outline:
          'border-input bg-background shadow-xs hover:bg-accent hover:text-accent-foreground active:scale-[0.98] dark:bg-input/30 dark:hover:bg-input/60',
        secondary: 'bg-secondary text-secondary-foreground hover:bg-secondary/80 active:scale-[0.98]',
        ghost: 'hover:bg-accent hover:text-accent-foreground data-[state=open]:bg-accent active:scale-[0.97]',
        link: 'text-primary underline-offset-4 hover:underline',
      },
      size: {
        /** 32px: dialog footers, forms. */
        default: 'h-8 px-3',
        /** 28px: the compact default for chrome (top bar, toolbars, panels). */
        sm: 'h-7 px-2.5',
        /** 24px: dense surfaces such as chat cards and inline row actions. */
        xs: 'h-6 gap-1 rounded-md px-2 text-xs [&_svg:not([class*=size-])]:size-3.5',
        lg: 'h-9 px-4',
        icon: 'size-8',
        /** 28px square icon button. */
        'icon-sm': 'size-7',
      },
    },
    defaultVariants: {
      variant: 'default',
      size: 'default',
    },
  },
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  asChild?: boolean;
}

const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, asChild = false, ...props }, ref) => {
    const Comp = asChild ? Slot : 'button';
    return <Comp className={cn(buttonVariants({ variant, size, className }))} ref={ref} {...props} />;
  },
);
Button.displayName = 'Button';

export { Button, buttonVariants };

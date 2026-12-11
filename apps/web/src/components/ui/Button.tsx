import { cva, type VariantProps } from 'class-variance-authority';
import type { ComponentProps } from 'react';
import { cn } from '../../lib/cn.ts';
import { pressable } from './control.ts';

const buttonVariants = cva(
  `inline-flex items-center justify-center gap-2 rounded-md font-medium whitespace-nowrap ${pressable} [&_svg]:size-4 [&_svg]:shrink-0`,
  {
    variants: {
      variant: {
        // The one vermilion action in a view.
        primary: 'bg-accent text-on-accent shadow-sm hover:bg-accent-hover active:bg-accent-press',
        secondary:
          'border border-border bg-card text-strong shadow-sm hover:border-border-strong hover:bg-paper-1',
        ghost: 'text-body hover:bg-sunk hover:text-strong',
        danger: 'bg-danger-500 text-on-accent shadow-sm hover:bg-danger-600',
        link: 'h-auto px-0 text-link underline-offset-2 hover:underline active:translate-y-0 active:inset-shadow-none',
      },
      size: {
        sm: 'h-8 px-3 text-sm',
        md: 'h-10 px-4 text-sm',
        lg: 'h-12 px-5 text-md',
      },
    },
    defaultVariants: { variant: 'secondary', size: 'md' },
  },
);

export type ButtonProps = ComponentProps<'button'> & VariantProps<typeof buttonVariants>;

export function Button({ className, variant, size, type = 'button', ...props }: ButtonProps) {
  return (
    <button type={type} className={cn(buttonVariants({ variant, size }), className)} {...props} />
  );
}

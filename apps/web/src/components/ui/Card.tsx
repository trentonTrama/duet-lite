import { cva, type VariantProps } from 'class-variance-authority';
import type { ComponentProps } from 'react';
import { cn } from '../../lib/cn.ts';

const cardVariants = cva('rounded-lg', {
  variants: {
    variant: {
      default: 'border border-border-subtle bg-card shadow-sm',
      sunk: 'bg-sunk inset-shadow-press',
      outlined: 'border border-border bg-card',
      flat: 'bg-card',
    },
    // A variant, not a class to override: `cn` doesn't merge `p-0` over `p-4`.
    padding: { none: '', md: 'p-4' },
  },
  defaultVariants: { variant: 'default', padding: 'md' },
});

export type CardProps = ComponentProps<'div'> & VariantProps<typeof cardVariants>;

export function Card({ className, variant, padding, ...props }: CardProps) {
  return <div className={cn(cardVariants({ variant, padding }), className)} {...props} />;
}

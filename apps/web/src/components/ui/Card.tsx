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
  },
  defaultVariants: { variant: 'default' },
});

export type CardProps = ComponentProps<'div'> & VariantProps<typeof cardVariants>;

export function Card({ className, variant, ...props }: CardProps) {
  return <div className={cn(cardVariants({ variant }), 'p-4', className)} {...props} />;
}

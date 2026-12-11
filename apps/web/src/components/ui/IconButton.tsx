import { cva, type VariantProps } from 'class-variance-authority';
import type { ComponentProps } from 'react';
import { cn } from '../../lib/cn.ts';
import { focusable, press } from './control.ts';

const iconButtonVariants = cva(
  `inline-flex shrink-0 items-center justify-center rounded-md ${focusable} ${press} [&_svg]:shrink-0`,
  {
    variants: {
      variant: {
        ghost: 'text-body hover:bg-sunk hover:text-strong',
        outline:
          'border border-border bg-card text-strong shadow-sm hover:border-border-strong hover:bg-paper-1',
        solid: 'bg-ink-900 text-paper-0 shadow-sm hover:bg-ink-800',
      },
      // 16px icons in dense rows, 18px by default.
      size: {
        sm: 'size-8 [&_svg]:size-4',
        md: 'size-10 [&_svg]:size-4.5',
        lg: 'size-12 [&_svg]:size-4.5',
      },
    },
    defaultVariants: { variant: 'ghost', size: 'md' },
  },
);

// An icon alone says nothing to a screen reader, so the label is required.
export type IconButtonProps = Omit<ComponentProps<'button'>, 'aria-label'> &
  VariantProps<typeof iconButtonVariants> & { label: string };

export function IconButton({
  className,
  variant,
  size,
  label,
  type = 'button',
  ...props
}: IconButtonProps) {
  return (
    <button
      type={type}
      aria-label={label}
      title={label}
      className={cn(iconButtonVariants({ variant, size }), className)}
      {...props}
    />
  );
}

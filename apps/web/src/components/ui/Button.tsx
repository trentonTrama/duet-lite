import { cva, type VariantProps } from 'class-variance-authority';
import type { ComponentProps } from 'react';
import { cn } from '../../lib/cn.ts';
import { focusable, press } from './control.ts';

// No two classes here set the same property: `cn` doesn't merge them, so CSS order would decide.
const buttonVariants = cva(
  `inline-flex items-center justify-center gap-2 rounded-md font-medium whitespace-nowrap ${focusable} [&_svg]:size-4 [&_svg]:shrink-0`,
  {
    variants: {
      variant: {
        // The one vermilion action in a view.
        primary: `bg-accent text-on-accent shadow-sm hover:bg-accent-hover active:bg-accent-press ${press}`,
        secondary: `border border-border bg-card text-strong shadow-sm hover:border-border-strong hover:bg-paper-1 ${press}`,
        ghost: `text-body hover:bg-sunk hover:text-strong ${press}`,
        danger: `bg-danger-500 text-on-accent shadow-sm hover:bg-danger-600 ${press}`,
        // Sits in a line of text: no box, no press, and no size (see Button).
        link: 'text-sm text-link underline-offset-2 hover:underline',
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
  // `null` turns the size off, default included, so a link keeps the height of its line.
  const sized = variant === 'link' ? null : size;
  return (
    <button
      type={type}
      className={cn(buttonVariants({ variant, size: sized }), className)}
      {...props}
    />
  );
}

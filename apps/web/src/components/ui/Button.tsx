import { cva, type VariantProps } from 'class-variance-authority';
import type { ComponentProps } from 'react';
import { cn } from '../../lib/cn.ts';
import { focusable, press } from './control.ts';

// The shape every boxed variant shares. Not in the base, so a link stays inline text: it takes the
// size of the line it's in and wraps with it.
const box = `inline-flex items-center justify-center gap-2 rounded-md whitespace-nowrap ${press}`;

// No two classes here set the same property: `cn` doesn't merge them, so CSS order would decide.
// Exported so a link that goes somewhere can look like a button, rather than wrap one.
export const buttonVariants = cva(`font-medium ${focusable} [&_svg]:size-4 [&_svg]:shrink-0`, {
  variants: {
    variant: {
      // The one vermilion action in a view.
      primary: `${box} bg-accent text-on-accent shadow-sm hover:bg-accent-hover active:bg-accent-press`,
      secondary: `${box} border border-border bg-card text-strong shadow-sm hover:border-border-strong hover:bg-paper-1`,
      ghost: `${box} text-body hover:bg-sunk hover:text-strong`,
      danger: `${box} bg-danger-500 text-on-accent shadow-sm hover:bg-danger-600`,
      // Underlined at rest: next to body text the vermilion alone is about 1.7:1, under the 3:1
      // WCAG asks of a link that only its color sets apart.
      link: 'rounded-xs text-link underline decoration-accent-300 underline-offset-2 hover:decoration-current',
    },
    size: {
      sm: 'h-8 px-3 text-sm',
      md: 'h-10 px-4 text-sm',
      lg: 'h-12 px-5 text-md',
    },
  },
  defaultVariants: { variant: 'secondary', size: 'md' },
});

export type ButtonProps = ComponentProps<'button'> & VariantProps<typeof buttonVariants>;

export function Button({ className, variant, size, type = 'button', ...props }: ButtonProps) {
  // `null` turns the size off, default included, so a link keeps the size of its line.
  const sized = variant === 'link' ? null : size;
  return (
    <button
      type={type}
      className={cn(buttonVariants({ variant, size: sized }), className)}
      {...props}
    />
  );
}

import { cva, type VariantProps } from 'class-variance-authority';
import type { ComponentProps } from 'react';
import { cn } from '../../lib/cn.ts';
import { fieldBox } from './control.ts';
import { useFieldControl } from './Field.tsx';

const textareaVariants = cva('min-h-24 resize-y px-3 py-2 leading-normal', {
  // Mono for text that's code or a path, such as a prompt or a working folder.
  variants: { mono: { true: 'font-mono text-xs', false: 'text-sm' } },
  defaultVariants: { mono: false },
});

export type TextareaProps = ComponentProps<'textarea'> &
  VariantProps<typeof textareaVariants> & { invalid?: boolean };

export function Textarea({
  className,
  mono,
  invalid,
  id,
  required,
  'aria-describedby': describedBy,
  ...props
}: TextareaProps) {
  const field = useFieldControl({ id, required, invalid, 'aria-describedby': describedBy });
  return (
    <textarea
      {...props}
      {...field}
      className={cn(fieldBox, textareaVariants({ mono }), className)}
    />
  );
}

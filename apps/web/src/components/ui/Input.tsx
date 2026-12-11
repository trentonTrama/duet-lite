import { cva, type VariantProps } from 'class-variance-authority';
import type { ComponentProps, ReactNode } from 'react';
import { cn } from '../../lib/cn.ts';
import { fieldBox } from './control.ts';
import { useFieldControl } from './Field.tsx';

export const fieldSizes = cva('', {
  variants: { size: { sm: 'h-8 text-xs', md: 'h-10 text-sm', lg: 'h-12 text-md' } },
  defaultVariants: { size: 'md' },
});

// After the input in the DOM, whichever side they sit on, so they can fade with it.
const affix =
  'pointer-events-none absolute flex text-muted [&_svg]:size-4 [&_svg]:shrink-0 top-1/2 -translate-y-1/2 peer-disabled:opacity-50';

export type InputProps = Omit<ComponentProps<'input'>, 'size'> &
  VariantProps<typeof fieldSizes> & {
    invalid?: boolean;
    /** An icon inside the field, before or after the text. It's decoration: the label names it. */
    leading?: ReactNode;
    trailing?: ReactNode;
  };

export function Input({
  className,
  size,
  invalid,
  leading,
  trailing,
  id,
  required,
  'aria-describedby': describedBy,
  ...props
}: InputProps) {
  const field = useFieldControl({ id, required, invalid, 'aria-describedby': describedBy });
  const input = (
    <input
      {...props}
      {...field}
      className={cn(
        fieldBox,
        fieldSizes({ size }),
        leading ? 'pl-9' : 'pl-3',
        trailing ? 'pr-9' : 'pr-3',
        className,
      )}
    />
  );
  if (!leading && !trailing) return input;
  return (
    <div className="relative">
      {input}
      {leading && (
        <span aria-hidden className={cn(affix, 'left-3')}>
          {leading}
        </span>
      )}
      {trailing && (
        <span aria-hidden className={cn(affix, 'right-3')}>
          {trailing}
        </span>
      )}
    </div>
  );
}

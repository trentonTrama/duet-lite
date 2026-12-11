import { type VariantProps } from 'class-variance-authority';
import { ChevronDown } from 'lucide-react';
import type { ComponentProps } from 'react';
import { cn } from '../../lib/cn.ts';
import { fieldBox } from './control.ts';
import { useFieldControl } from './Field.tsx';
import { fieldSizes } from './Input.tsx';

export type SelectProps = Omit<ComponentProps<'select'>, 'size'> &
  VariantProps<typeof fieldSizes> & { invalid?: boolean };

/**
 * The browser's own select, with the field's look: its list, keys and screen reader support come
 * for free. Options are `<option>` children.
 */
export function Select({
  className,
  size,
  invalid,
  id,
  required,
  'aria-describedby': describedBy,
  ...props
}: SelectProps) {
  const field = useFieldControl({ id, required, invalid, 'aria-describedby': describedBy });
  return (
    <div className="relative">
      <select
        {...props}
        {...field}
        className={cn(
          fieldBox,
          fieldSizes({ size }),
          'cursor-pointer appearance-none pr-9 pl-3',
          className,
        )}
      />
      <ChevronDown
        aria-hidden
        className="pointer-events-none absolute top-1/2 right-3 size-4 -translate-y-1/2 text-muted peer-disabled:opacity-50"
      />
    </div>
  );
}

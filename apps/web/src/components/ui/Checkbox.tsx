import { Check, Minus } from 'lucide-react';
import { useCallback, useEffect, useRef, type ComponentProps, type ReactNode } from 'react';
import { cn } from '../../lib/cn.ts';
import { ChoiceRow, describedBy } from './ChoiceRow.tsx';
import { choiceBox } from './control.ts';

export type CheckboxProps = Omit<ComponentProps<'input'>, 'type'> & {
  label: ReactNode;
  description?: ReactNode;
  /** Some but not all of what it stands for, such as a "select all". Only a DOM property sets it. */
  indeterminate?: boolean;
};

const mark = 'pointer-events-none col-start-1 row-start-1 size-3.5 text-on-accent opacity-0';

export function Checkbox({
  id,
  label,
  description,
  indeterminate = false,
  disabled,
  className,
  ref,
  'aria-describedby': ownDescription,
  ...props
}: CheckboxProps) {
  const input = useRef<HTMLInputElement | null>(null);
  useEffect(() => {
    if (input.current) input.current.indeterminate = indeterminate;
  }, [indeterminate]);
  // Keep our own handle for `indeterminate` and still hand the input to the caller's ref.
  const setRef = useCallback(
    (node: HTMLInputElement | null) => {
      input.current = node;
      if (typeof ref === 'function') ref(node);
      else if (ref) ref.current = node;
    },
    [ref],
  );
  return (
    <ChoiceRow
      id={id}
      label={label}
      description={description}
      disabled={disabled}
      className={className}
      control={(ids) => (
        <>
          <input
            {...props}
            ref={setRef}
            id={ids.id}
            type="checkbox"
            disabled={disabled}
            aria-describedby={describedBy(ids.descriptionId, ownDescription)}
            className={cn(
              choiceBox,
              'rounded-xs indeterminate:border-accent indeterminate:bg-accent indeterminate:inset-shadow-none',
            )}
          />
          {/* Both marks, shown by the input's own state: a click clears `indeterminate` in the DOM
              while the prop may still say otherwise. */}
          <Check
            aria-hidden
            strokeWidth={3.5}
            className={cn(mark, 'peer-[:checked:not(:indeterminate)]:opacity-100')}
          />
          <Minus
            aria-hidden
            strokeWidth={3.5}
            className={cn(mark, 'peer-indeterminate:opacity-100')}
          />
        </>
      )}
    />
  );
}

import { Check, Minus } from 'lucide-react';
import { useEffect, useRef, type ComponentProps, type ReactNode } from 'react';
import { cn } from '../../lib/cn.ts';
import { choiceBox, choiceLabel, choiceText, description as descriptionClass } from './control.ts';

export type CheckboxProps = Omit<ComponentProps<'input'>, 'type' | 'ref'> & {
  label: ReactNode;
  description?: ReactNode;
  /** Some but not all of what it stands for, such as a "select all". Only a DOM property sets it. */
  indeterminate?: boolean;
};

export function Checkbox({
  label,
  description,
  indeterminate = false,
  disabled,
  className,
  ...props
}: CheckboxProps) {
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (input.current) input.current.indeterminate = indeterminate;
  }, [indeterminate]);
  const Mark = indeterminate ? Minus : Check;
  return (
    <label
      className={cn(
        choiceLabel,
        disabled ? 'cursor-not-allowed opacity-50' : 'cursor-pointer',
        className,
      )}
    >
      <span className="mt-px grid shrink-0 place-items-center">
        <input
          ref={input}
          type="checkbox"
          disabled={disabled}
          className={cn(
            choiceBox,
            'rounded-xs indeterminate:border-accent indeterminate:bg-accent indeterminate:inset-shadow-none',
          )}
          {...props}
        />
        <Mark
          aria-hidden
          strokeWidth={3.5}
          className="pointer-events-none col-start-1 row-start-1 size-3.5 text-on-accent opacity-0 peer-checked:opacity-100 peer-indeterminate:opacity-100"
        />
      </span>
      <span className={choiceText}>
        {label}
        {description && <span className={descriptionClass}>{description}</span>}
      </span>
    </label>
  );
}

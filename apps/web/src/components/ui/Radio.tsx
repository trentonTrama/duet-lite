import { createContext, use, type ComponentProps, type ReactNode } from 'react';
import { cn } from '../../lib/cn.ts';
import { choiceBox, choiceLabel, choiceText, description as descriptionClass } from './control.ts';

type Group = { name: string; value: string | undefined; onValueChange: (value: string) => void };
const RadioGroupContext = createContext<Group | null>(null);

export type RadioGroupProps = Group & {
  legend: ReactNode;
  className?: string;
  children: ReactNode;
};

/**
 * One answer of several. A fieldset, so its legend names the group, and native radios, so arrow
 * keys move between them and only one is on.
 */
export function RadioGroup({ legend, className, children, ...group }: RadioGroupProps) {
  return (
    <fieldset className={cn('m-0 flex flex-col gap-2 border-0 p-0', className)}>
      <legend className="mb-2 p-0 text-sm font-medium tracking-snug text-strong">{legend}</legend>
      <RadioGroupContext value={group}>{children}</RadioGroupContext>
    </fieldset>
  );
}

export type RadioProps = Omit<ComponentProps<'input'>, 'type' | 'value'> & {
  value: string;
  label: ReactNode;
  description?: ReactNode;
};

export function Radio({ value, label, description, disabled, className, ...props }: RadioProps) {
  const group = use(RadioGroupContext);
  const grouped = group
    ? {
        name: group.name,
        checked: group.value === value,
        onChange: () => {
          group.onValueChange(value);
        },
      }
    : {};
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
          type="radio"
          value={value}
          disabled={disabled}
          className={cn(choiceBox, 'rounded-full')}
          {...props}
          {...grouped}
        />
        <span
          aria-hidden
          className="pointer-events-none col-start-1 row-start-1 size-2 scale-0 rounded-full bg-on-accent [transition:scale_var(--dur-fast)_var(--ease-press)] peer-checked:scale-100"
        />
      </span>
      <span className={choiceText}>
        {label}
        {description && <span className={descriptionClass}>{description}</span>}
      </span>
    </label>
  );
}

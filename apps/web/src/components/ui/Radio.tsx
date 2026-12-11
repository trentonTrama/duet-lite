import { createContext, use, type ChangeEvent, type ComponentProps, type ReactNode } from 'react';
import { cn } from '../../lib/cn.ts';
import { ChoiceRow, describedBy } from './ChoiceRow.tsx';
import { choiceBox } from './control.ts';

type Group = { name: string; value: string | undefined; onValueChange: (value: string) => void };
const RadioGroupContext = createContext<Group | null>(null);

export type RadioGroupProps = Group & {
  legend: ReactNode;
  className?: string;
  children: ReactNode;
};

/**
 * One answer of several. A fieldset, so its legend names the group, and native radios, so arrow
 * keys move between them and only one is on. The group owns its radios' `name` and `checked`.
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

export function Radio({
  id,
  value,
  label,
  description,
  disabled,
  className,
  onChange,
  'aria-describedby': ownDescription,
  ...props
}: RadioProps) {
  const group = use(RadioGroupContext);
  // In a group, the caller's own onChange still runs, before the group hears of the change.
  const grouped = group
    ? {
        name: group.name,
        checked: group.value === value,
        onChange: (event: ChangeEvent<HTMLInputElement>) => {
          onChange?.(event);
          group.onValueChange(value);
        },
      }
    : { onChange };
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
            {...grouped}
            id={ids.id}
            type="radio"
            value={value}
            disabled={disabled}
            aria-describedby={describedBy(ids.descriptionId, ownDescription)}
            className={cn(choiceBox, 'rounded-full')}
          />
          <span
            aria-hidden
            className="pointer-events-none col-start-1 row-start-1 size-2 scale-0 rounded-full bg-on-accent [transition:scale_var(--dur-fast)_var(--ease-press)] peer-checked:scale-100"
          />
        </>
      )}
    />
  );
}

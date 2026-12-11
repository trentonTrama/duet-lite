import { useId, type ReactNode } from 'react';
import { cn } from '../../lib/cn.ts';

type ChoiceIds = { id: string; descriptionId: string | undefined };

type ChoiceRowProps = {
  id?: string | undefined;
  label: ReactNode;
  description?: ReactNode;
  disabled?: boolean | undefined;
  className?: string | undefined;
  /** The checkbox or radio, given the ids that tie it to its label and description. */
  control: (ids: ChoiceIds) => ReactNode;
};

/**
 * A checkbox or radio beside its label. The label names it and the description describes it, so a
 * screen reader reads "Every TODO, checkbox, 3 of 5 selected" rather than one long name. `group`
 * so the box can darken when the row is hovered.
 */
export function ChoiceRow({
  id: ownId,
  label,
  description,
  disabled,
  className,
  control,
}: ChoiceRowProps) {
  const generated = useId();
  const id = ownId ?? generated;
  const descriptionId = description ? `${id}-description` : undefined;
  return (
    <div
      className={cn(
        'group inline-flex items-start gap-2 text-sm text-body',
        disabled && 'opacity-50',
        className,
      )}
    >
      <span className="mt-px grid shrink-0 place-items-center">
        {control({ id, descriptionId })}
      </span>
      <span className="leading-snug">
        <label htmlFor={id} className={disabled ? 'cursor-not-allowed' : 'cursor-pointer'}>
          {label}
        </label>
        {description && (
          <span
            id={descriptionId}
            className="mt-0.5 block font-mono text-2xs tracking-wide text-muted"
          >
            {description}
          </span>
        )}
      </span>
    </div>
  );
}

/** The control's own description, if it brings one, beside the row's. */
export const describedBy = (...ids: (string | undefined)[]) =>
  ids.filter(Boolean).join(' ') || undefined;

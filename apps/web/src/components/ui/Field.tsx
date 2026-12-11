import { createContext, use, useId, type ReactNode } from 'react';
import { cn } from '../../lib/cn.ts';

type FieldState = { id: string; noteId: string | undefined; invalid: boolean; required: boolean };
const FieldContext = createContext<FieldState | null>(null);

export type FieldProps = {
  /** The control's id. A Field names its control by id, so set it here, not on the control. */
  id?: string;
  label: ReactNode;
  /** A line under the control. An `error` takes its place and marks the control invalid. */
  hint?: ReactNode;
  error?: ReactNode;
  required?: boolean;
  className?: string;
  children: ReactNode;
};

/** A label, the one Input, Textarea or Select it names, and a hint or error that describes it. */
export function Field({
  id: ownId,
  label,
  hint,
  error,
  required = false,
  className,
  children,
}: FieldProps) {
  const generated = useId();
  const id = ownId ?? generated;
  const invalid = Boolean(error);
  const note = invalid ? error : hint;
  const noteId = note ? `${id}-note` : undefined;
  return (
    <div className={cn('flex flex-col gap-2', className)}>
      <label htmlFor={id} className="text-sm font-medium tracking-snug text-strong">
        {label}
        {/* The control says it's required to a screen reader; the mark is for the eye. */}
        {required && (
          <span aria-hidden className="ml-0.5 text-accent-500">
            *
          </span>
        )}
      </label>
      <FieldContext value={{ id, noteId, invalid, required }}>{children}</FieldContext>
      {note && (
        <p
          id={noteId}
          // An error that appears after a submit or a blur is read out at once, not only when the
          // field is next focused.
          role={invalid ? 'alert' : undefined}
          className={cn(
            'font-mono text-2xs tracking-wide',
            invalid ? 'text-danger-600' : 'text-muted',
          )}
        >
          {note}
        </p>
      )}
    </div>
  );
}

type ControlProps = {
  id?: string;
  required?: boolean;
  invalid?: boolean;
  'aria-describedby'?: string;
};

/**
 * The attributes that tie a control to the Field around it, if there is one. Inside a Field its id
 * wins, since the label points at it; otherwise the control's own props win, and its own
 * description is kept beside the Field's.
 */
export function useFieldControl({ id, required, invalid, ...own }: ControlProps) {
  const field = use(FieldContext);
  const isInvalid = invalid ?? field?.invalid ?? false;
  const describedBy = [field?.noteId, own['aria-describedby']].filter(Boolean).join(' ');
  return {
    id: field?.id ?? id,
    required: required ?? field?.required,
    'aria-invalid': isInvalid || undefined,
    'aria-describedby': describedBy || undefined,
  };
}

import type { ComponentProps } from 'react';
import { cn } from '../../lib/cn.ts';
import { focusable, press } from './control.ts';

const shape = 'inline-flex h-7 items-center gap-1.5 rounded-full border px-3 text-xs';
const look = (selected: boolean) =>
  selected ? 'border-accent-300 bg-accent-100 text-accent-600' : 'border-border bg-card text-body';

export type TagProps = ComponentProps<'span'>;

/**
 * A pill that's only shown, such as a conversation's tags. It has no selected look: a span can't
 * tell a screen reader it's selected, so that would be color alone. Use ToggleTag for that.
 */
export function Tag({ className, ...props }: TagProps) {
  return <span className={cn(shape, look(false), className)} {...props} />;
}

export type ToggleTagProps = Omit<ComponentProps<'button'>, 'aria-pressed'> & {
  selected: boolean;
};

/**
 * A pill that turns on and off, such as a filter, and says which it is. Choosing one of several
 * answers is a radio group instead, so arrow keys move between them and only one is on.
 */
export function ToggleTag({ selected, className, type = 'button', ...props }: ToggleTagProps) {
  return (
    <button
      type={type}
      aria-pressed={selected}
      className={cn(
        shape,
        look(selected),
        focusable,
        press,
        !selected && 'hover:border-border-strong hover:bg-paper-1',
        className,
      )}
      {...props}
    />
  );
}

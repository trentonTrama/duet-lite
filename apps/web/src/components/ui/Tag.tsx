import type { ComponentProps } from 'react';
import { cn } from '../../lib/cn.ts';
import { pressable } from './control.ts';

export type TagProps = Omit<ComponentProps<'button'>, 'aria-pressed'> & { selected?: boolean };

/** A pill for filters, conversation tags and answer options. It toggles, so it says whether it's on. */
export function Tag({ selected = false, className, type = 'button', ...props }: TagProps) {
  return (
    <button
      type={type}
      aria-pressed={selected}
      className={cn(
        `inline-flex h-7 items-center gap-1.5 rounded-full border px-3 text-xs ${pressable}`,
        selected
          ? 'border-accent-300 bg-accent-100 text-accent-600'
          : 'border-border bg-card text-body hover:border-border-strong hover:bg-paper-1',
        className,
      )}
      {...props}
    />
  );
}

import { cva, type VariantProps } from 'class-variance-authority';
import type { ComponentProps, ReactNode } from 'react';
import { cn } from '../../lib/cn.ts';

// Off, the track is ink-400: 3:1 against paper-0 and paper-1, and the paper thumb 3:1 against it.
const track = cva(
  [
    'peer col-start-1 row-start-1 m-0 cursor-pointer appearance-none rounded-full bg-ink-400',
    'inset-shadow-press outline-none [transition:var(--transition-control)]',
    'checked:bg-accent focus-visible:ring-3 focus-visible:ring-focus disabled:cursor-not-allowed',
  ].join(' '),
  { variants: { size: { sm: 'h-5 w-8', md: 'h-6 w-10' } }, defaultVariants: { size: 'md' } },
);

// The thumb sits 2px in, and travels the track's width less its own and both insets.
const thumb = cva(
  'pointer-events-none col-start-1 row-start-1 ml-0.5 self-center rounded-full bg-paper-0 shadow-sm [transition:translate_var(--dur-fast)_var(--ease-press)]',
  {
    variants: {
      size: { sm: 'size-4 peer-checked:translate-x-3', md: 'size-5 peer-checked:translate-x-4' },
    },
    defaultVariants: { size: 'md' },
  },
);

export type SwitchProps = Omit<ComponentProps<'input'>, 'type' | 'role' | 'size'> &
  VariantProps<typeof track> & { label: ReactNode };

/** On or off, taking effect at once, such as a setting. A checkbox with the switch role. */
export function Switch({ label, size, disabled, className, ...props }: SwitchProps) {
  return (
    <label
      className={cn(
        'inline-flex items-center gap-3 text-sm text-body',
        disabled ? 'cursor-not-allowed opacity-50' : 'cursor-pointer',
        className,
      )}
    >
      <span className="grid shrink-0">
        <input
          type="checkbox"
          role="switch"
          disabled={disabled}
          className={track({ size })}
          {...props}
        />
        <span aria-hidden className={thumb({ size })} />
      </span>
      {label}
    </label>
  );
}

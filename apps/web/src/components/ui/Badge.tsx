import type { StatusTone } from '@duet-lite/design-system';
import type { ComponentProps } from 'react';
import { cn } from '../../lib/cn.ts';

// Each tone's 600 on its 100 wash; docs/design-system.md lists them under Contrast.
const tones: Record<StatusTone, { badge: string; dot: string }> = {
  neutral: { badge: 'bg-ink-050 text-ink-700', dot: 'bg-ink-500' },
  success: { badge: 'bg-success-100 text-success-600', dot: 'bg-success-600' },
  warning: { badge: 'bg-warning-100 text-warning-600', dot: 'bg-warning-600' },
  danger: { badge: 'bg-danger-100 text-danger-600', dot: 'bg-danger-600' },
  info: { badge: 'bg-info-100 text-info-600', dot: 'bg-info-600' },
};

export type BadgeProps = ComponentProps<'span'> & { tone?: StatusTone; dot?: boolean };

/** A status. Pick its tone and label from `states.ts`, never by hand. */
export function Badge({
  tone = 'neutral',
  dot = false,
  className,
  children,
  ...props
}: BadgeProps) {
  const look = tones[tone];
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 rounded-sm px-1.5 py-0.5 font-mono text-3xs font-medium tracking-caps uppercase',
        look.badge,
        className,
      )}
      {...props}
    >
      {dot && <span aria-hidden className={cn('size-1.5 rounded-full', look.dot)} />}
      {children}
    </span>
  );
}

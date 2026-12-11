// What every control shares: the token transition and the 3px vermilion focus ring. The ring is
// Tailwind's ring, which stacks with the shadow, so a resting shadow and a press don't hide it.
// Tailwind 4 moves a press with `translate`, which the token's `transform` doesn't cover, so it's
// added here to ease too.
export const focusable = [
  '[transition:var(--transition-control),translate_var(--dur-fast)_var(--ease-press)] outline-none select-none',
  'focus-visible:ring-3 focus-visible:ring-focus',
  'disabled:pointer-events-none disabled:opacity-50',
].join(' ');

// A press moves the control down 1px and swaps its shadow for the letterpress inset. Kept apart
// from `focusable` so a control that shouldn't sink, such as a link, can leave it out.
export const press = 'active:translate-y-px active:shadow-none active:inset-shadow-press';

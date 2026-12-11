// What every control shares: the token transition and the 3px vermilion focus ring. The ring is
// Tailwind's ring, which stacks with the shadow, so a resting shadow and a press don't hide it.
export const focusable = [
  '[transition:var(--transition-control)] outline-none select-none',
  'focus-visible:ring-3 focus-visible:ring-accent/35',
  'disabled:pointer-events-none disabled:opacity-50',
].join(' ');

// A press moves the control down 1px and swaps its shadow for the letterpress inset. Kept apart
// from `focusable` so a control that shouldn't sink, such as a link, can leave it out.
export const press = 'active:translate-y-px active:shadow-none active:inset-shadow-press';

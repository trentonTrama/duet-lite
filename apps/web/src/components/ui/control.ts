// What every pressable control shares: the token transition, the 3px vermilion focus ring, and a
// press that moves it down 1px and swaps its shadow for the letterpress inset.
export const pressable = [
  '[transition:var(--transition-control)] outline-none select-none',
  'focus-visible:shadow-[var(--ring)]',
  'active:translate-y-px active:shadow-none active:inset-shadow-press',
  'disabled:pointer-events-none disabled:opacity-50',
].join(' ');

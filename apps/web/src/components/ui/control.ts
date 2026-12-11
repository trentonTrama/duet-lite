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

// The edge of a field, a checkbox or a radio is all that shows it's there, so it needs 3:1 against
// the paper (WCAG 1.4.11). `border-default` is 1.5:1 and `border-strong` 2.2:1; `ink-400` is 3:1 on
// paper-0 and paper-1, and `ink-500` is 4.2:1 or more on every paper.
// A disabled field doesn't darken on hover, since it won't respond, and an invalid one stays red.
// Both are said here rather than left to the order Tailwind writes its variants in.
const edge = 'border-ink-400 enabled:not-aria-invalid:hover:border-ink-500';

// A text field: paper fill with the letterpress inset. The ring shows on any focus, a click
// included, since that's where typing goes. An invalid field stays red when hovered or focused.
// `peer`, so an icon placed after it can fade with it when it's disabled.
export const fieldBox = [
  `peer w-full rounded-sm border bg-paper-0 text-strong inset-shadow-press ${edge} outline-none`,
  '[transition:var(--transition-control)] placeholder:text-muted',
  'focus:border-accent-400 focus:ring-3 focus:ring-focus aria-invalid:border-danger-500',
  'disabled:cursor-not-allowed disabled:bg-paper-2 disabled:opacity-50',
].join(' ');

// A checkbox or radio's own box, restyled from the native input so it keeps the input's keys and
// semantics. Darker than a field's edge: it's smaller, and sits on any paper.
export const choiceBox = [
  'peer col-start-1 row-start-1 m-0 size-4.5 cursor-pointer appearance-none border-[1.5px] border-ink-500',
  'bg-paper-0 inset-shadow-press outline-none [transition:var(--transition-control)]',
  'checked:border-accent checked:bg-accent checked:inset-shadow-none',
  'focus-visible:ring-3 focus-visible:ring-focus disabled:cursor-not-allowed',
].join(' ');

// The label beside a checkbox, radio or switch, and the mono line under it.
export const choiceLabel = 'inline-flex items-start gap-2 text-sm text-body';
export const choiceText = 'leading-snug';
export const description = 'mt-0.5 block font-mono text-2xs tracking-wide text-muted';

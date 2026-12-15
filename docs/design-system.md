# The design system

The new frontend looks like **Trenton Trama**: warm paper surfaces, cool slate ink, and one sharp vermilion accent. Its
tokens live in [`packages/design-system`](../packages/design-system), and every screen in `apps/web` is styled from
them. This replaces "colors, type and spacing from today's UI" in the frontend issues: keep today's **layout, wording
and shortcuts**, but take the **look** from here.

The source is the Trenton Trama design system, and the screens it was tried on are in the duet-lite mockups
(meeting page, calendar, and a sheet of every API state). Both are on claude.ai, private to the repo's owner: ask for
access, or work from this page, which has everything a change needs.

**Light only.** The design system has no dark theme, and the new app doesn't offer one, even though today's UI may.

## What's in the package

| File | What it is |
|---|---|
| `src/styles.css` | Every token, the bundled fonts, and a small base layer (page color, body type, headings, links) |
| `src/tokens/*.css` | The tokens, one file per kind: colors, typography, spacing, radii, elevation, motion |
| `src/theme.css` | A Tailwind 4 theme made from the tokens. Removes Tailwind's own palette, radii and shadows |
| `src/states.ts` | How each status and kind from the API looks: a badge tone and a label |

## Using it in `apps/web`

Load it once, in the app's main stylesheet, in this order:

```css
@import 'tailwindcss';
@import '@duet-lite/design-system/styles.css' layer(base);
@import '@duet-lite/design-system/theme.css';
```

`layer(base)` puts its base rules (page, headings, links) under Tailwind's utilities. Loaded unlayered, they
would beat any class on an `a` or a heading, so a sidebar link couldn't be anything but vermilion.

Then use the theme's utilities: `bg-app`, `bg-card`, `bg-sunk`, `text-strong`, `text-body`, `text-muted`,
`border-border`, `bg-accent`, `font-mono`, `text-2xs`, `tracking-caps`, `rounded-md`, `shadow-sm`,
`inset-shadow-press`. Tailwind's default colors are gone on purpose, so `bg-blue-500` doesn't build.

For a status, use `states.ts` rather than choosing a color:

```tsx
import { runStatusLook } from '@duet-lite/design-system';

const { tone, label, dot } = runStatusLook[run.status];
return <Badge tone={tone} dot={dot}>{label}</Badge>;
```

The maps are keyed by the contract's types, so a new status in the spec fails the type check until it has a look.

## Rules

**Color**
- Paper for surfaces: `paper-1` for the app and sidebar, `paper-0` for the thread and cards, `paper-2` for wells and the
  document drawer. Slate ink for text and lines.
- **One vermilion element per view:** the main action (Send, for example), focus rings, links, the current item's dot,
  a required field's star, and a checkbox, radio or switch that's on. Never a status, never a large area.
- Statuses use the inky semantic hues through `states.ts`: info while something runs, warning while it waits on the
  user, danger when it failed or is blocked, success when it's done.
- No color outside the tokens. If something needs one, add a token in a PR first.
- Danger leans crimson (`danger-500` #d13d56), so a danger button never reads as the vermilion main action
  (`accent-500` #bc3713).

**Contrast**
- Text people need to read reaches WCAG AA, 4.5:1, and the focus ring 3:1 on every paper, WCAG's minimum for an
  indicator. `test/contrast.test.ts` checks the pairs below; a component that puts text on a new surface adds its
  pair there.
- `text-faint` (`ink-400`) is 3:1, so it's for disabled text and decoration only. Placeholders and hints use
  `text-muted`.
- The edge of a control has to be seen too, 3:1 (WCAG 1.4.11), and `border-default` (1.5:1) and `border-strong`
  (2.2:1) aren't enough. A field's border is `ink-400` (3:1 on `paper-0` and `paper-1`), a checkbox's or radio's
  `ink-500`, and a switch's track `ink-400` when off. So these are darker than the source design system's.
  `test/contrast.test.ts` checks the edges too.

| Text | On |
|---|---|
| White (`text-on-accent`) | `accent-400`, `accent-500`, `accent-600`, `danger-500`, `danger-600` |
| `text-link` (`accent-500`), `text-strong`, `text-body` | `paper-0`, `paper-1`, `paper-2` |
| `text-muted` | `paper-0`, `paper-1` only: on `paper-2` it's 4.2:1 |
| `danger-600` (a field's error, a danger menu item) | `paper-0`, `paper-1`, `paper-2` |
| `paper-0` (a toast, a tooltip) | `ink-900` |
| `accent-600` (a selected tag) | `accent-100`, `accent-050` |
| Each tone's `600` (badges), and `ink-700` for neutral | That tone's `100` wash, and `ink-050` for neutral |

**Type**
- Space Grotesk for everything readable. IBM Plex Mono, uppercase with caps tracking, for labels, statuses, times,
  counts, sizes and project keys: `TUE 15 DEC · 10:00–10:30 ET`, `OFF`, `720 B`.
- Sentence case everywhere else. No exclamation marks.
- On screen a task is still a **TODO** and a document an **artifact** (issue #14).

**Shape and depth**
- Radii: `rounded-sm` (4px) for inputs and tags, `rounded-md` (6px) for buttons, `rounded-lg` (10px) for cards and
  dialogs, `rounded-xl` (16px) for panels, `rounded-full` for pills and avatars.
- Most surfaces pair a hairline border with a soft shadow. Wells and pressed controls use `inset-shadow-press`.
- Hover steps the surface up (`paper-0` to `paper-1`) and the border to `border-strong`. Press moves a control down 1px
  and swaps its shadow for the inset. Focus shows the 3px vermilion ring (`--ring`).

**Motion**
- `--dur-fast` (140ms) for controls, `--dur-base` (200ms) for overlays, crisp easing. No bounce and no endless
  animation. The tokens drop every duration to 0 under `prefers-reduced-motion`.

**Icons**
- Lucide line icons, 1.75–2px stroke, 16px in dense rows and 18px by default, in the text's color. No emoji anywhere,
  and none as an icon.

## Components

The shared components in `apps/web/src/components/ui/` (shadcn/ui, issue #14) are restyled to these tokens. Their
variants follow the design system's own:

| Component | Variants |
|---|---|
| Button | `primary` (vermilion, one per view), `secondary` (paper and border), `ghost`, `danger`, `link`. Sizes 32, 40, 48px |
| IconButton | `ghost`, `outline`, `solid`. Always has a label |
| Badge | Tones `neutral`, `success`, `warning`, `danger`, `info`, with an optional dot. Uppercase mono |
| Tag, ToggleTag | Pill chip. `Tag` is only shown, such as a conversation's tags; `ToggleTag` turns on and off, such as a filter, and `selected` uses the accent wash |
| Card | `default` (hairline and shadow), `sunk` (inset well), `outlined`, `flat` |
| Field | A label, its Input, Textarea or Select, and a mono hint or error that describes it. An error is read out as it appears. `required` adds a vermilion star. Set an `id` on the Field, not the control |
| Input, Textarea, Select | Letterpress inset. Input and Select sizes 32, 40, 48px; Input takes an icon; Textarea `mono` for code and paths |
| Checkbox, RadioGroup and Radio, Switch | Native inputs restyled, so keys and screen readers work as usual. A radio group is a fieldset. A description describes its control, it doesn't name it |
| Dialog | A native modal `<dialog>` over an ink scrim, near the top of the window like today's. A title, an optional description and footer; `size` `md` (560px) or `lg` (760px). Escape, the close button and the scrim close it through `onOpenChange` |
| Menu, MenuItem, MenuSeparator | A menu button: `trigger` renders the Button or IconButton that opens it. Arrows, Home, End and a letter move through it; Escape and Tab close it, and choosing an item puts focus back on the button. `tone="danger"` for an item that deletes |
| Toast | `useToast()` shows a short note at the bottom of the window, paper on ink, like today's, for 4s. `ToastProvider` wraps the app once. Read out politely |
| Tooltip | A hint above one control, such as a shortcut, on hover after 400ms or at once on keyboard focus. Describes the control, replaces its `title`, and Escape hides it |
| Tabs, TabList, Tab, TabPanel | `underline` for a page's views, marked in ink, not vermilion; `pills`, in a well, for smaller views inside a panel. Each tab shows a panel: a setting that only switches is a RadioGroup or ToggleTags. A `count` beside the label, as today's tabs show. Arrows select as they move |
| Markdown | The one way to show Markdown from Claude, files or the API: GitHub's flavour, `#12` linked to that TODO as today, and no raw HTML, which shows as text. Links go only to the web, email or the app's own pages; images show their alt text instead of loading |

## Patterns from the mockups

- **Thread list:** like a forum's. Each row has the thread's title, its blurb in two lines at most, then its number of
  replies and its last post. Opening it shows every post in place. Each reply starts below a rule, with its title over
  its text; the opening post has the thread's title.
- **Thread:** an agent's message has a square ink avatar with its handle in mono; the user's has a round paper one. A
  `note` sits in a recessed well, a `wrap-up` in an outlined box, a `status` message is a centered mono line between
  rules, and an `error` is a danger line.
- **Active run:** a recessed bar above the content with an info dot, the run's `activity` and a Stop button.
- **Question:** an outlined card with its options as tags. Once answered, a success badge and "Claude gets this on its
  next run".
- **Approval:** an outlined card showing the tool and **all** of its input in mono, in a well. Approve is a secondary
  button and still asks twice (issue #14).
- **Documents:** open in a drawer on the right, on `paper-2`, with the document on a `paper-0` card.

## Changing it

The tokens come from the design system, so change them there first, then copy them here. `npm run test:new` checks
that the theme only points at tokens that exist, that values Tailwind shares with the tokens match, and that no
stylesheet loads anything from the web.

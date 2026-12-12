// Every text color the design system means to use on a surface reaches WCAG AA, 4.5:1, and the focus
// ring 3:1. The pairs are the ones docs/design-system.md lists; add one here when a component puts text
// on a new surface.
import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';

// Comments out, as in tokens.test.ts, so a value quoted in one can't stand in for the real token.
const read = (file: string) =>
  readFileSync(new URL(`../src/tokens/${file}`, import.meta.url), 'utf8').replace(
    /\/\*[\s\S]*?\*\//g,
    '',
  );
const tokens = new Map(
  [
    ...[read('colors.css'), read('elevation.css')]
      .join('\n')
      .matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g),
  ].map((m) => [m[1] ?? '', (m[2] ?? '').trim()]),
);

type Rgba = { rgb: [number, number, number]; alpha: number };

// Follows `var(--x)` aliases down to a hex value, or a `color-mix` of one with transparent.
function color(name: string): Rgba {
  const value = tokens.get(name);
  if (value === undefined) throw new Error(`No token ${name}`);
  const alias = /^var\((--[\w-]+)\)$/.exec(value);
  if (alias) return color(alias[1] ?? '');
  const mix = /^color-mix\(in srgb, var\((--[\w-]+)\) ([\d.]+)%, transparent\)$/.exec(value);
  if (mix) return { ...color(mix[1] ?? ''), alpha: Number(mix[2]) / 100 };
  if (!/^#[0-9a-f]{6}$/i.test(value))
    throw new Error(`${name} isn't a color this test reads: ${value}`);
  const [r = 0, g = 0, b = 0] = [1, 3, 5].map((i) => parseInt(value.slice(i, i + 2), 16));
  return { rgb: [r, g, b], alpha: 1 };
}

// What a see-through color looks like on an opaque one.
function over({ rgb, alpha }: Rgba, surface: Rgba): [number, number, number] {
  const [r, g, b] = rgb.map((v, i) => alpha * v + (1 - alpha) * (surface.rgb[i] ?? 0));
  return [r ?? 0, g ?? 0, b ?? 0];
}

function luminance(rgb: [number, number, number]): number {
  const [r = 0, g = 0, b = 0] = rgb
    .map((v) => v / 255)
    .map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(text: string, surface: string): number {
  const back = color(surface);
  const [a, b] = [luminance(over(color(text), back)), luminance(back.rgb)];
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

const paper = ['--paper-0', '--paper-1', '--paper-2'];
const pairs: [text: string, surfaces: string[]][] = [
  // The main action, its hover and its press, and the danger button.
  [
    '--text-on-accent',
    ['--accent-500', '--accent-400', '--accent-600', '--danger-500', '--danger-600'],
  ],
  // Links and the selected tag.
  ['--text-link', paper],
  ['--accent-600', ['--accent-100', '--accent-050']],
  // Body and muted text.
  ['--text-strong', paper],
  ['--text-body', paper],
  ['--text-muted', ['--paper-0', '--paper-1']],
  // A field's error, and a danger menu item, highlighted on paper-2 as it's hovered or focused.
  ['--danger-600', paper],
  // A toast and a tooltip: paper text on ink.
  ['--paper-0', ['--ink-900']],
  // Badges: each tone's text on its wash.
  ['--ink-700', ['--ink-050']],
  ['--success-600', ['--success-100']],
  ['--warning-600', ['--warning-100']],
  ['--danger-600', ['--danger-100']],
  ['--info-600', ['--info-100']],
];

test.each(pairs)('%s reaches 4.5:1 on its surfaces', (text, surfaces) => {
  for (const surface of surfaces)
    expect(contrast(text, surface), `${text} on ${surface}`).toBeGreaterThanOrEqual(4.5);
});

test.each(paper)('the focus ring reaches 3:1 on %s', (surface) => {
  expect(contrast('--ring-color', surface)).toBeGreaterThanOrEqual(3);
});

// A control's edge is all that shows it's there, so it needs 3:1 too (WCAG 1.4.11): a field's
// border, the danger border of an invalid one, a checkbox's or radio's edge, and a switch that's
// off (its track on the paper, and its paper thumb on the track).
const edges: [edge: string, surfaces: string[]][] = [
  ['--ink-400', ['--paper-0', '--paper-1']],
  ['--danger-500', ['--paper-0', '--paper-1']],
  ['--ink-500', paper],
  ['--paper-0', ['--ink-400']],
];

test.each(edges)('the control edge %s reaches 3:1 on its surfaces', (edge, surfaces) => {
  for (const surface of surfaces)
    expect(contrast(edge, surface), `${edge} on ${surface}`).toBeGreaterThanOrEqual(3);
});

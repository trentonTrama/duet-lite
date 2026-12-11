// Every text color the design system means to use on a surface reaches WCAG AA, 4.5:1. The pairs
// are the ones docs/design-system.md lists; add one here when a component puts text on a new surface.
import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';

const css = readFileSync(new URL('../src/tokens/colors.css', import.meta.url), 'utf8');
const colors = new Map(
  [...css.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)].map((m) => [m[1] ?? '', (m[2] ?? '').trim()]),
);

// Follows `var(--x)` aliases down to a hex value.
function hex(name: string): string {
  const value = colors.get(name);
  if (value === undefined) throw new Error(`No token ${name}`);
  const alias = /^var\((--[\w-]+)\)$/.exec(value);
  return alias ? hex(alias[1] ?? '') : value;
}

function luminance(color: string): number {
  const [r = 0, g = 0, b = 0] = [1, 3, 5]
    .map((i) => parseInt(color.slice(i, i + 2), 16) / 255)
    .map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(text: string, surface: string): number {
  const [a, b] = [luminance(hex(text)), luminance(hex(surface))];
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

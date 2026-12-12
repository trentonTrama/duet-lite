/** A part of a Markdown document, from one heading to the next. The text before the first has none. */
export type Section = { heading: string | null; source: string };

/**
 * Splits Markdown at its headings, as today's viewer does, so each section can be commented on.
 * A `#` inside a fenced code block isn't a heading.
 */
export function splitSections(markdown: string): Section[] {
  const sections: Section[] = [];
  let current: { heading: string | null; lines: string[] } = { heading: null, lines: [] };
  let fenced = false;
  const push = () => {
    if (current.heading !== null || current.lines.join('').trim())
      sections.push({ heading: current.heading, source: current.lines.join('\n') });
  };
  for (const line of markdown.split('\n')) {
    if (/^\s*(```|~~~)/.test(line)) fenced = !fenced;
    const heading = fenced ? null : /^#{1,6}\s+(.+?)\s*#*\s*$/.exec(line);
    if (heading?.[1]) {
      push();
      current = { heading: heading[1].replace(/[*_`]/g, '').trim(), lines: [] };
    }
    current.lines.push(line);
  }
  push();
  return sections;
}

/** A passage as it's kept: one line, its spaces collapsed, at most 600 characters, as today. */
export const passage = (selected: string) => selected.replace(/\s+/g, ' ').trim().slice(0, 600);

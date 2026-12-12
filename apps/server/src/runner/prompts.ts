// Every prompt sent to Claude is a file in apps/server/prompts/, with {{variables}}. Prompts are code: a changed
// word changes what Claude does, so each has a snapshot test, and rendering is strict. A variable the template
// doesn't use, or one it uses that isn't given, is a mistake, not a blank.
import { readFileSync } from 'node:fs';
import path from 'node:path';

const FOLDER = path.resolve(import.meta.dirname, '../../prompts');
const VARIABLE = /\{\{(\w+)\}\}/g;

const cache = new Map<string, string>();

/** A prompt's template, as written. Its last newline is the file's, not the prompt's. */
export function template(name: string): string {
  let text = cache.get(name);
  if (text === undefined) {
    if (!/^[a-z0-9-]+(\/[a-z0-9-]+)?$/.test(name))
      throw new Error(`No prompt is called "${name}".`);
    text = readFileSync(path.join(FOLDER, `${name}.md`), 'utf8').replace(/\n$/, '');
    cache.set(name, text);
  }
  return text;
}

/** The variables a template uses, in order, once each. */
export function variablesOf(name: string): string[] {
  return [...new Set([...template(name).matchAll(VARIABLE)].map((match) => match[1] ?? ''))];
}

/** Fills a template. Values are put in as they are: nothing in them is read as a variable. */
export function render(name: string, values: Record<string, string | number>): string {
  const wanted = variablesOf(name);
  const missing = wanted.filter((key) => !(key in values));
  const extra = Object.keys(values).filter((key) => !wanted.includes(key));
  if (missing.length > 0 || extra.length > 0) {
    throw new Error(
      `Prompt "${name}": ${[
        missing.length > 0 ? `missing ${missing.join(', ')}` : '',
        extra.length > 0 ? `not used: ${extra.join(', ')}` : '',
      ]
        .filter(Boolean)
        .join('; ')}.`,
    );
  }
  return template(name).replace(VARIABLE, (_, key: string) => String(values[key]));
}

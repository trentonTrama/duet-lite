// The desktop's own settings, in its userData folder: things only the desktop has, like when to
// show a macOS notification. Everything else is the backend's.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const NOTIFY = ['all', 'scheduled', 'off'] as const;
export type Notify = (typeof NOTIFY)[number];

export interface DesktopSettings {
  /** When Claude replies, only for scheduled runs, or never: as today's "Notify me". */
  notify: Notify;
}

const defaults: DesktopSettings = { notify: 'all' };

export function loadSettings(file: string): DesktopSettings {
  try {
    const saved: unknown = JSON.parse(readFileSync(file, 'utf8'));
    const notify = (saved as { notify?: unknown } | null)?.notify;
    return { notify: NOTIFY.find((value) => value === notify) ?? defaults.notify };
  } catch {
    // Missing or unreadable: start from the defaults rather than not at all.
    return { ...defaults };
  }
}

export function saveSettings(file: string, settings: DesktopSettings): void {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, `${JSON.stringify(settings, null, 2)}\n`);
}

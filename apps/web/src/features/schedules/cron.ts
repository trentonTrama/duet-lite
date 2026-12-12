// Today's "When" picker: a preset and its few fields, made into a five-field cron and read back
// from one. Anything a preset can't say is `custom`, typed as cron.

export type Preset = 'minutes' | 'hourly' | 'daily' | 'weekdays' | 'weekly' | 'monthly' | 'custom';

export type When = {
  preset: Preset;
  /** `HH:MM`, for daily, weekdays, weekly and monthly. */
  time: string;
  /** The minute past the hour, for hourly. */
  minute: string;
  /** 0 is Sunday, for weekly. */
  dayOfWeek: string;
  dayOfMonth: string;
  /** Every this many minutes. */
  every: string;
};

export const presets: [Preset, string][] = [
  ['minutes', 'Every N minutes'],
  ['hourly', 'Every hour'],
  ['daily', 'Every day'],
  ['weekdays', 'Weekdays'],
  ['weekly', 'Every week'],
  ['monthly', 'Every month'],
  ['custom', 'Custom (cron)'],
];

export const days = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

const isNumber = (field: string) => /^\d+$/.test(field);
// A number typed in a field, kept in range; an empty or odd one is the fallback.
const clamp = (value: string, min: number, max: number, fallback: number) =>
  isNumber(value) ? Math.min(max, Math.max(min, Number(value))) : fallback;
const pad = (value: string) => value.padStart(2, '0');

/** Which preset a cron is, and its fields. */
export function cronToWhen(cron: string): When {
  const base: When = {
    preset: 'custom',
    time: '09:00',
    minute: '0',
    dayOfWeek: '1',
    dayOfMonth: '1',
    every: '30',
  };
  const fields = cron.trim().split(/\s+/);
  if (fields.length !== 5) return base;
  const [minute = '', hour = '', dom = '', month = '', dow = ''] = fields;
  const rest = [hour, dom, month, dow];
  const every = /^\*\/(\d+)$/.exec(minute);
  if (every?.[1] && rest.every((field) => field === '*'))
    return { ...base, preset: 'minutes', every: every[1] };
  if (!isNumber(minute)) return base;
  if (rest.every((field) => field === '*')) return { ...base, preset: 'hourly', minute };
  if (!isNumber(hour) || month !== '*') return base;
  const time = `${pad(hour)}:${pad(minute)}`;
  if (dom === '*' && dow === '*') return { ...base, preset: 'daily', time };
  if (dom === '*' && dow === '1-5') return { ...base, preset: 'weekdays', time };
  if (dom === '*' && isNumber(dow))
    return { ...base, preset: 'weekly', time, dayOfWeek: String(Number(dow) % 7) };
  if (isNumber(dom) && dow === '*') return { ...base, preset: 'monthly', time, dayOfMonth: dom };
  return base;
}

/** The cron a preset makes. `custom` has none: the cron is typed. */
export function whenToCron(when: When): string | null {
  const [hour = '9', minute = '0'] = when.time.split(':').map((part) => String(Number(part)));
  switch (when.preset) {
    case 'minutes':
      return `*/${clamp(when.every, 1, 59, 30)} * * * *`;
    case 'hourly':
      return `${clamp(when.minute, 0, 59, 0)} * * * *`;
    case 'daily':
      return `${minute} ${hour} * * *`;
    case 'weekdays':
      return `${minute} ${hour} * * 1-5`;
    case 'weekly':
      return `${minute} ${hour} * * ${when.dayOfWeek}`;
    case 'monthly':
      return `${minute} ${hour} ${clamp(when.dayOfMonth, 1, 31, 1)} * *`;
    case 'custom':
      return null;
  }
}

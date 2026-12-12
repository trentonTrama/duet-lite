import { describe, expect, it } from 'vitest';
import { cronToWhen, whenToCron } from './cron.ts';

describe('the When picker', () => {
  it('reads each preset back from the cron it makes', () => {
    for (const cron of [
      '*/15 * * * *',
      '5 * * * *',
      '30 8 * * *',
      '30 8 * * 1-5',
      '0 16 * * 5',
      '0 9 1 * *',
    ])
      expect(whenToCron(cronToWhen(cron))).toBe(cron);
  });

  it('names the preset and its fields', () => {
    expect(cronToWhen('30 8 * * 1-5')).toMatchObject({ preset: 'weekdays', time: '08:30' });
    expect(cronToWhen('0 16 * * 7')).toMatchObject({ preset: 'weekly', dayOfWeek: '0' });
    expect(cronToWhen('0 9 15 * *')).toMatchObject({ preset: 'monthly', dayOfMonth: '15' });
  });

  it('leaves anything else as cron', () => {
    for (const cron of ['0 9 * 1 *', '0 9,17 * * *', 'every day', '', '0 9 * * 1,3'])
      expect(cronToWhen(cron).preset).toBe('custom');
    expect(whenToCron({ ...cronToWhen(''), preset: 'custom' })).toBeNull();
  });

  it('keeps numbers in range', () => {
    expect(whenToCron({ ...cronToWhen(''), preset: 'minutes', every: '0' })).toBe('*/1 * * * *');
    expect(whenToCron({ ...cronToWhen(''), preset: 'minutes', every: '' })).toBe('*/30 * * * *');
    expect(whenToCron({ ...cronToWhen(''), preset: 'hourly', minute: '75' })).toBe('59 * * * *');
  });
});

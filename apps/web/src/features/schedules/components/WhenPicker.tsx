import { getCronPreviewOptions } from '@duet-lite/contract/react-query';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Field, Input, Select } from '../../../components/ui/index.ts';
import { formatWhen } from '../../../lib/format.ts';
import { cronToWhen, days, presets, whenToCron, type Preset, type When } from '../cron.ts';
import { useDebounced } from '../hooks/useDebounced.ts';

const small = 'w-20';

/**
 * Today's "When": a preset with its fields, which write the cron, or the cron itself. Below it,
 * what the cron means and its next three runs, from the API.
 */
export function WhenPicker({ cron, onChange }: { cron: string; onChange: (cron: string) => void }) {
  // Chosen by hand; otherwise the preset is whatever the cron reads as.
  const [isCustom, setCustom] = useState(false);
  const when = cronToWhen(cron);
  const preset: Preset = isCustom ? 'custom' : when.preset;
  const set = (change: Partial<When>) => {
    const next = whenToCron({ ...when, preset, ...change });
    if (next !== null) onChange(next);
  };
  const number = (key: 'every' | 'minute' | 'dayOfMonth', label: string, max: number) => (
    <Input
      type="number"
      size="sm"
      aria-label={label}
      min={key === 'minute' ? 0 : 1}
      max={max}
      value={when[key]}
      onChange={(event) => {
        set({ [key]: event.target.value });
      }}
      className={small}
    />
  );
  return (
    <fieldset className="m-0 flex flex-col gap-3 rounded-lg border border-border p-4">
      <legend className="px-1 text-sm font-medium text-strong">When</legend>
      <div className="flex flex-wrap items-center gap-2 text-sm text-body">
        <div className="w-48">
          <Select
            size="sm"
            aria-label="Repeats"
            value={preset}
            onChange={(event) => {
              const chosen = event.target.value as Preset;
              setCustom(chosen === 'custom');
              if (chosen !== 'custom') set({ preset: chosen });
            }}
          >
            {presets.map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </Select>
        </div>
        {preset === 'minutes' && <>every {number('every', 'Minutes', 59)} minutes</>}
        {preset === 'hourly' && <>at minute {number('minute', 'Minute past the hour', 59)}</>}
        {preset === 'weekly' && (
          <>
            on
            <div className="w-36">
              <Select
                size="sm"
                aria-label="Day of the week"
                value={when.dayOfWeek}
                onChange={(event) => {
                  set({ dayOfWeek: event.target.value });
                }}
              >
                {days.map((day, index) => (
                  <option key={day} value={index}>
                    {day}
                  </option>
                ))}
              </Select>
            </div>
          </>
        )}
        {preset === 'monthly' && <>on day {number('dayOfMonth', 'Day of the month', 31)}</>}
        {['daily', 'weekdays', 'weekly', 'monthly'].includes(preset) && (
          <>
            at
            <Input
              type="time"
              size="sm"
              aria-label="Time"
              value={when.time}
              onChange={(event) => {
                if (event.target.value) set({ time: event.target.value });
              }}
              className="w-32"
            />
          </>
        )}
      </div>
      <Field label="cron" hint="minute hour day-of-month month day-of-week, in local time">
        <Input
          size="sm"
          value={cron}
          readOnly={preset !== 'custom'}
          spellCheck={false}
          onChange={(event) => {
            onChange(event.target.value);
          }}
          className="font-mono"
        />
      </Field>
      <CronPreview cron={cron} />
    </fieldset>
  );
}

function CronPreview({ cron }: { cron: string }) {
  const expression = useDebounced(cron.trim());
  const preview = useQuery({
    ...getCronPreviewOptions({ query: { expression } }),
    enabled: expression !== '',
    // The last answer stays while the next is on its way, so the line doesn't flicker.
    placeholderData: keepPreviousData,
  });
  return (
    <p role="status" className="min-h-5 text-sm text-muted">
      {expression === '' ? null : preview.isError ? (
        'Can’t check this cron right now.'
      ) : !preview.data ? null : preview.data.isValid ? (
        <>
          <strong className="text-strong">{preview.data.description}</strong> · next:{' '}
          {preview.data.nextRuns.map(formatWhen).join(' · ')}
        </>
      ) : (
        <span className="text-danger-600">{preview.data.error ?? 'This cron doesn’t work.'}</span>
      )}
    </p>
  );
}

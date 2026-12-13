import { getSettingsOptions } from '@duet-lite/contract/react-query';
import type { Settings } from '@duet-lite/contract/types';
import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import {
  Button,
  Field,
  Input,
  LoadError,
  Loading,
  Switch,
  useToast,
} from '../../../components/ui/index.ts';
import { apiErrorMessage } from '../../../lib/apiError.ts';
import { useDraft } from '../../../lib/live/useDraft.ts';
import { useUpdateSettings } from '../../memory/index.ts';

/**
 * `#/settings`: what duet-lite keeps for the user. About me is edited where it always was, on
 * Context & memory; auto-save is the same switch as there. Calendar sync has its own Save, the
 * page's one main action.
 */
export function SettingsPage() {
  const settings = useQuery(getSettingsOptions());
  return (
    <div className="mx-auto max-w-4xl px-8 py-6">
      <h1 className="text-2xl">Settings</h1>
      <div className="mt-5 flex flex-col gap-4">
        {settings.isPending ? (
          <Loading>Loading your settings…</Loading>
        ) : !settings.data ? (
          <LoadError
            error={settings.error}
            what="Couldn’t load your settings."
            onRetry={() => void settings.refetch()}
          />
        ) : (
          <>
            <AboutMeSummary aboutMe={settings.data.aboutMe} />
            <AutoSave isOn={settings.data.isMemoryAutoSaveOn} />
            <CalendarSync settings={settings.data} />
          </>
        )}
        <Section id="desktop" title="In the desktop app">
          <p className="text-sm text-body">
            Notifications, the data folder and opening at login are in the menu-bar menu of the
            duet-lite desktop app.
          </p>
        </Section>
      </div>
    </div>
  );
}

function Section({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section
      aria-labelledby={id}
      className="flex flex-col gap-3 rounded-lg border border-border-subtle bg-card p-4"
    >
      <h2 id={id} className="text-lg font-medium text-strong">
        {title}
      </h2>
      {children}
    </section>
  );
}

// Only the app may change settings (the API answers 403 to anything else): say how to get to it.
function saveError(error: unknown, fallback: string) {
  const code =
    typeof error === 'object' && error !== null && 'error' in error
      ? (error.error as { code?: unknown } | null)?.code
      : undefined;
  return code === 'forbidden'
    ? 'Only the duet-lite app can change settings. Open it from the desktop app, or from the link the server prints when it starts.'
    : apiErrorMessage(error, fallback);
}

function AboutMeSummary({ aboutMe }: { aboutMe: string }) {
  return (
    <Section id="about-me" title="About me">
      <p className="text-sm text-body">
        {aboutMe
          ? 'What Claude is told up front, on every run.'
          : 'Empty. Tell Claude who you are, who you work with and how you like things done, once, instead of in every TODO.'}
      </p>
      <Link
        to="/mem"
        className="text-sm text-link underline decoration-accent-300 underline-offset-2"
      >
        {aboutMe ? 'Edit it in Context & memory' : 'Write it in Context & memory'}
      </Link>
    </Section>
  );
}

function AutoSave({ isOn }: { isOn: boolean }) {
  const update = useUpdateSettings();
  const toast = useToast();
  return (
    <Section id="memory" title="Memory">
      <div>
        <Switch
          label="Let Claude save memories as it works"
          checked={isOn}
          disabled={update.isPending}
          onChange={(event) => {
            update.mutate(
              { body: { isMemoryAutoSaveOn: event.target.checked } },
              {
                onError: (error) => {
                  toast(saveError(error, 'Couldn’t change it.'));
                },
              },
            );
          }}
        />
        <p className="mt-1 ml-12 text-sm text-muted">
          New ones are marked for review in Context &amp; memory. Off: Claude suggests them in its
          reply instead.
        </p>
      </div>
    </Section>
  );
}

function CalendarSync({ settings }: { settings: Settings }) {
  const minutes = useDraft(String(settings.calendarSyncMinutes));
  const update = useUpdateSettings();
  const toast = useToast();
  const value = minutes.draft.trim();
  const invalid = !/^\d+$/.test(value);
  const save = () => {
    if (invalid) return;
    update.mutate(
      { body: { calendarSyncMinutes: Number(value) } },
      {
        onSuccess: () => {
          toast('Saved');
        },
      },
    );
  };
  return (
    <Section id="calendar" title="Calendar">
      <form
        className="flex flex-wrap items-start gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          save();
        }}
      >
        <Field
          label="Sync a week again after (minutes)"
          hint="A week synced longer ago than this syncs again when you open it. 0 turns it off."
          error={
            minutes.edited && invalid
              ? 'A whole number of minutes, 0 or more.'
              : update.error
                ? saveError(update.error, 'Couldn’t save it.')
                : undefined
          }
          className="max-w-md flex-1"
        >
          <Input
            inputMode="numeric"
            value={minutes.draft}
            onChange={(event) => {
              minutes.setDraft(event.target.value);
              if (update.error) update.reset();
            }}
          />
        </Field>
        <Button
          type="submit"
          variant="primary"
          className="mt-7"
          disabled={!minutes.edited || invalid || update.isPending}
        >
          Save
        </Button>
      </form>
    </Section>
  );
}

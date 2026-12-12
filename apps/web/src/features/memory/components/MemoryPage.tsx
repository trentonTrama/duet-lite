import {
  getMemoryPreviewOptions,
  getSettingsOptions,
  listMemoriesOptions,
} from '@duet-lite/contract/react-query';
import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { Plus } from 'lucide-react';
import {
  buttonVariants,
  LoadError,
  Loading,
  Switch,
  useToast,
} from '../../../components/ui/index.ts';
import { apiErrorMessage } from '../../../lib/apiError.ts';
import { useUpdateSettings } from '../hooks/useMemoryChanges.ts';
import { toReview } from '../kinds.ts';
import { AboutMe, approxTokens } from './AboutMe.tsx';
import { ReviewQueue } from './ReviewQueue.tsx';

/** `#/mem`: today's Context & memory page. About me, then memory, its settings and its review. */
export function MemoryPage() {
  const settings = useQuery(getSettingsOptions());
  return (
    <div className="mx-auto max-w-4xl px-8 py-6">
      <h1 className="text-2xl">Context &amp; memory</h1>
      <p className="mt-2 text-sm text-body">
        Both go to Claude on every run, in every TODO, meeting and schedule.{' '}
        <strong>Context</strong> is what you tell it up front. <strong>Memory</strong> is what it
        learns along the way: people, your preferences, facts about your work, lessons. Changes
        apply from the next message.
      </p>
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
            <AboutMe settings={settings.data} />
            <MemorySection
              isAutoSaveOn={settings.data.isMemoryAutoSaveOn}
              aboutMeLength={settings.data.aboutMe.length}
            />
          </>
        )}
      </div>
    </div>
  );
}

function MemorySection({
  isAutoSaveOn,
  aboutMeLength,
}: {
  isAutoSaveOn: boolean;
  aboutMeLength: number;
}) {
  const memories = useQuery(listMemoriesOptions());
  // What a TODO outside any project gets: its size, and how many fit.
  const preview = useQuery(getMemoryPreviewOptions());
  const update = useUpdateSettings();
  const toast = useToast();
  const active = memories.data?.filter(({ status }) => status === 'active') ?? [];
  const sent = preview.data;
  return (
    <section
      aria-labelledby="memory"
      className="rounded-lg border border-border-subtle bg-card p-4"
    >
      <div className="flex flex-wrap items-center gap-3">
        <h2 id="memory" className="text-lg font-medium text-strong">
          Memory
        </h2>
        {memories.data && (
          <span className="text-sm text-muted">
            {active.length} active
            {sent && sent.availableCount > sent.memoryIds.length
              ? ` · ${String(sent.memoryIds.length)} fit in each run`
              : ''}
            {/* What's sent includes About me, which shows its own size. */}
            {sent ? ` · ${approxTokens(sent.length - aboutMeLength)}` : ''}
          </span>
        )}
        <Link
          to="/mem/new"
          className={buttonVariants({ variant: 'ghost', size: 'sm', className: 'ml-auto' })}
        >
          <Plus aria-hidden /> Add
        </Link>
      </div>
      <div className="mt-3">
        <Switch
          label="Let Claude save memories as it works"
          checked={isAutoSaveOn}
          disabled={update.isPending}
          onChange={(event) => {
            update.mutate(
              { body: { isMemoryAutoSaveOn: event.target.checked } },
              {
                onError: (error) => {
                  toast(apiErrorMessage(error, 'Couldn’t change it.'));
                },
              },
            );
          }}
        />
        <p className="mt-1 ml-12 text-sm text-muted">
          New ones are marked for review here. Off: Claude suggests them in its reply instead.
        </p>
      </div>
      <ul className="mt-3 flex list-disc flex-col gap-1 pl-5 text-sm text-muted">
        <li>
          Pinned memories are sent first, then the project’s own, then the most recently updated, up
          to {sent ? `${String(Math.round(sent.maxLength / 1000))}k` : 'a set number of'} characters
          per run.
        </li>
        <li>A memory tied to a project only goes to that project’s TODOs.</li>
        <li>
          Archive one to stop sending it without losing it. Memories that look like passwords or
          keys are refused.
        </li>
        <li>Wrapping up a TODO with lessons learned saves the lessons that apply beyond it.</li>
      </ul>
      {memories.isPending ? (
        <Loading className="mt-4">Loading memories…</Loading>
      ) : !memories.data ? (
        <LoadError
          className="mt-4"
          error={memories.error}
          what="Couldn’t load the memories."
          onRetry={() => void memories.refetch()}
        />
      ) : (
        <ReviewQueue memories={toReview(memories.data)} />
      )}
    </section>
  );
}

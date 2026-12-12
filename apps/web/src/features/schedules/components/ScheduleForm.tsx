import { getAppInfoOptions, listConversationsOptions } from '@duet-lite/contract/react-query';
import type { Schedule } from '@duet-lite/contract/types';
import { useQuery } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { type SyntheticEvent } from 'react';
import {
  Button,
  Field,
  Input,
  Radio,
  RadioGroup,
  Select,
  Switch,
  Textarea,
  useToast,
} from '../../../components/ui/index.ts';
import { apiErrorMessage } from '../../../lib/apiError.ts';
import { useDraft } from '../../../lib/live/useDraft.ts';
import { useCreateSchedule, useUpdateSchedule } from '../hooks/useScheduleChanges.ts';
import { DeleteSchedule } from './DeleteSchedule.tsx';
import { WhenPicker } from './WhenPicker.tsx';

/** `#/s/new`, as today's form. */
export function NewSchedulePage() {
  return (
    <div className="mx-auto max-w-4xl px-8 py-6">
      <h1 className="mb-5 text-2xl">New schedule</h1>
      <ScheduleForm />
    </div>
  );
}

/**
 * A new schedule's form, or a schedule's, on its page. Each field is a draft over the saved copy,
 * so a live update never overwrites what's being typed.
 */
export function ScheduleForm({ schedule }: { schedule?: Schedule }) {
  const navigate = useNavigate();
  const toast = useToast();
  const appInfo = useQuery(getAppInfoOptions());
  const title = useDraft(schedule?.title ?? '');
  // Today's default for a new one: weekdays at 9.
  const cron = useDraft(schedule?.cron ?? '0 9 * * 1-5');
  const instructions = useDraft(schedule?.instructions ?? '');
  const cwd = useDraft(schedule?.cwd ?? '');
  // Where each run goes: '' for a new TODO, a conversation's id, or 'pick' until one is chosen.
  const conversation = useDraft(String(schedule?.conversationId ?? ''));
  const target = conversation.draft === '' ? 'new-task' : 'conversation';
  const setTarget = (value: string) => {
    conversation.setDraft(value === 'new-task' ? '' : 'pick');
  };
  const enabled = useDraft(String(schedule?.isEnabled ?? true));
  const conversations = useQuery({
    ...listConversationsOptions({ query: { isArchived: false } }),
    enabled: target === 'conversation',
  });
  const create = useCreateSchedule();
  const update = useUpdateSchedule();
  const error = create.error ?? update.error;
  const drafts = [title, cron, instructions, cwd, conversation, enabled];
  const changedElsewhere = drafts.some((draft) => draft.changedElsewhere);
  const conversationId = /^\d+$/.test(conversation.draft) ? Number(conversation.draft) : null;
  const isReady =
    title.draft.trim() !== '' &&
    cron.draft.trim() !== '' &&
    instructions.draft.trim() !== '' &&
    (target === 'new-task' || conversationId !== null) &&
    // A saved schedule always has a folder: clearing it can't go back to the default.
    (!schedule || target !== 'new-task' || cwd.draft.trim() !== '');

  const submit = (event: SyntheticEvent) => {
    event.preventDefault();
    if (!isReady) return;
    const body = {
      title: title.draft.trim(),
      cron: cron.draft.trim(),
      instructions: instructions.draft,
      conversationId,
      // Left empty, the server uses its default folder.
      ...(cwd.draft.trim() ? { cwd: cwd.draft.trim() } : {}),
      isEnabled: enabled.draft === 'true',
    };
    if (schedule)
      update.mutate(
        { path: { scheduleId: schedule.id }, body },
        {
          onSuccess: () => {
            toast('Saved');
          },
        },
      );
    else
      create.mutate(
        { body },
        {
          onSuccess: (created) => {
            toast('Schedule created');
            void navigate({ to: '/s/$scheduleId', params: { scheduleId: String(created.id) } });
          },
        },
      );
  };

  return (
    <form
      onSubmit={submit}
      // What the API refused was about the old values: changing one clears it.
      onChange={() => {
        if (create.error) create.reset();
        if (update.error) update.reset();
      }}
      autoComplete="off"
      className="flex flex-col gap-5"
    >
      {changedElsewhere && (
        <p role="status" className="text-sm text-body">
          This schedule changed while you were editing. Saving keeps your version.
        </p>
      )}
      <Field label="Name" required>
        <Input
          value={title.draft}
          onChange={(event) => {
            title.setDraft(event.target.value);
          }}
          placeholder="Morning digest"
        />
      </Field>
      <WhenPicker cron={cron.draft} onChange={cron.setDraft} />
      <Field label="Prompt for Claude" required>
        <Textarea
          rows={6}
          value={instructions.draft}
          onChange={(event) => {
            instructions.setDraft(event.target.value);
          }}
          placeholder="Check my Slack mentions and Gmail from the last 24 hours and write a short digest as a Markdown artifact. Draft replies for anything urgent."
        />
      </Field>
      <RadioGroup legend="Each run" name="target" value={target} onValueChange={setTarget}>
        <Radio value="new-task" label="creates a new TODO" />
        <Radio
          value="conversation"
          label="posts into an existing conversation"
          description="Posting into one conversation keeps Claude’s memory between runs (and grows its context). A new TODO each run starts clean."
        />
        {target === 'conversation' && (
          <div className="ml-8 max-w-md">
            <Select
              aria-label="Conversation"
              value={conversation.draft === 'pick' ? '' : conversation.draft}
              onChange={(event) => {
                conversation.setDraft(event.target.value || 'pick');
              }}
            >
              <option value="">
                {conversations.isPending
                  ? 'Loading conversations…'
                  : conversations.isError
                    ? 'Couldn’t load the conversations'
                    : conversations.data.length === 0 && conversationId === null
                      ? 'No conversations yet'
                      : 'Pick a conversation…'}
              </option>
              {/* The one it posts into may be archived, so not listed: it still shows. */}
              {conversationId !== null &&
                !conversations.data?.some(({ id }) => id === conversationId) && (
                  <option value={conversationId}>Conversation {conversationId}</option>
                )}
              {conversations.data?.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.title ?? `Conversation ${item.id}`}
                </option>
              ))}
            </Select>
          </div>
        )}
      </RadioGroup>
      {target === 'new-task' && (
        <Field
          label="Working directory"
          hint={schedule ? undefined : 'Left empty, Claude works in the default folder.'}
          required={Boolean(schedule)}
        >
          <Input
            value={cwd.draft}
            onChange={(event) => {
              cwd.setDraft(event.target.value);
            }}
            placeholder={appInfo.data?.defaultCwd}
            className="font-mono"
          />
        </Field>
      )}
      <Switch
        label="Enabled"
        checked={enabled.draft === 'true'}
        onChange={(event) => {
          enabled.setDraft(String(event.target.checked));
        }}
      />
      {error && (
        <p role="alert" className="text-sm text-danger-600">
          {apiErrorMessage(error, 'Couldn’t save the schedule.')}
        </p>
      )}
      <div className="flex items-center gap-2">
        {schedule && <DeleteSchedule schedule={schedule} />}
        <span className="flex-1" />
        <Button onClick={() => void navigate({ to: '/s' })}>Cancel</Button>
        <Button
          type="submit"
          variant="primary"
          disabled={!isReady || create.isPending || update.isPending}
        >
          {schedule ? 'Save changes' : 'Create schedule'}
        </Button>
      </div>
    </form>
  );
}

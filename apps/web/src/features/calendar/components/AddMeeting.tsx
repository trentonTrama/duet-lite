import { createMeetingMutation } from '@duet-lite/contract/react-query';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { Plus } from 'lucide-react';
import { useState, type SyntheticEvent } from 'react';
import {
  Button,
  Dialog,
  Field,
  IconButton,
  Input,
  Select,
  Textarea,
  useToast,
} from '../../../components/ui/index.ts';
import { ymd } from '../dates.ts';
import { useCalendar } from '../useCalendar.ts';
import { useProjects } from '../useCalendarTitle.ts';
import { problem } from '../useSync.ts';

const pad = (n: number) => String(n).padStart(2, '0');

// The next half hour, as today's form starts.
function nextHalfHour(now = new Date()) {
  const next = new Date(now);
  next.setMinutes(now.getMinutes() < 30 ? 30 : 60, 0, 0);
  return { date: ymd(next), time: `${pad(next.getHours())}:${pad(next.getMinutes())}` };
}

/**
 * **＋ Add meeting**, for meetings that aren't on any calendar: in person, a call. `compact` is the
 * sidebar's icon; the page's is the view's one vermilion action.
 */
export function AddMeeting({ compact = false }: { compact?: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      {compact ? (
        <IconButton
          label="Add a meeting that isn’t on your calendar"
          variant="ghost"
          size="sm"
          onClick={() => {
            setOpen(true);
          }}
        >
          <Plus />
        </IconButton>
      ) : (
        <Button
          variant="primary"
          size="sm"
          onClick={() => {
            setOpen(true);
          }}
        >
          <Plus aria-hidden />
          Add meeting
        </Button>
      )}
      {/* Mounted only while open, so each opening starts from a fresh form. */}
      {open && (
        <AddMeetingDialog
          onClose={() => {
            setOpen(false);
          }}
        />
      )}
    </>
  );
}

function AddMeetingDialog({ onClose }: { onClose: () => void }) {
  const { search } = useCalendar();
  const projects = useProjects();
  const navigate = useNavigate();
  const client = useQueryClient();
  const toast = useToast();
  const start = nextHalfHour();
  const [form, setForm] = useState({
    title: '',
    date: start.date,
    time: start.time,
    minutes: '30',
    projectId: search.project ? String(search.project) : '',
    description: '',
  });
  const [tried, setTried] = useState(false);
  const create = useMutation({
    ...createMeetingMutation(),
    onSuccess: async (meeting) => {
      // Every list of meetings may hold it now: the week's, its project's.
      await client.invalidateQueries({
        predicate: ({ queryKey: [key] }) =>
          typeof key === 'object' &&
          key !== null &&
          /meetings$/i.test(String((key as { _id?: unknown })._id)),
      });
      onClose();
      void navigate({ to: '/c/$meetingId', params: { meetingId: String(meeting.id) } });
    },
    onError: (error) => {
      toast(problem(error));
    },
  });

  const startsAt = new Date(`${form.date}T${form.time}`);
  const minutes = Number(form.minutes);
  const errors = {
    title: form.title.trim() ? undefined : 'Give it a title',
    when: Number.isNaN(startsAt.getTime()) ? 'Pick a date and time' : undefined,
    minutes: Number.isInteger(minutes) && minutes > 0 ? undefined : 'A whole number of minutes',
  };
  const submit = (event: SyntheticEvent) => {
    event.preventDefault();
    setTried(true);
    if (errors.title || errors.when || errors.minutes || create.isPending) return;
    create.mutate({
      body: {
        title: form.title.trim(),
        startsAt: startsAt.toISOString(),
        endsAt: new Date(startsAt.getTime() + minutes * 60_000).toISOString(),
        projectId: form.projectId ? Number(form.projectId) : null,
        description: form.description.trim() || null,
      },
    });
  };
  const set = (key: keyof typeof form) => (event: { target: { value: string } }) => {
    setForm((was) => ({ ...was, [key]: event.target.value }));
  };

  return (
    <Dialog
      open
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
      title="Add a meeting"
      description="For meetings that aren’t on your calendar (in person, a call). Calendar meetings come in with Sync."
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" type="submit" form="add-meeting" disabled={create.isPending}>
            Add meeting
          </Button>
        </>
      }
    >
      <form id="add-meeting" noValidate onSubmit={submit} className="flex flex-col gap-4">
        <Field label="Title" required error={tried ? errors.title : undefined}>
          {/* The dialog's first field, where typing starts. */}
          <Input
            autoFocus
            value={form.title}
            onChange={set('title')}
            placeholder="Coffee with Jane"
          />
        </Field>
        <div className="grid grid-cols-[1fr_auto_6rem] gap-3">
          <Field label="Date" error={tried ? errors.when : undefined}>
            <Input type="date" value={form.date} onChange={set('date')} />
          </Field>
          <Field label="Start">
            <Input type="time" value={form.time} onChange={set('time')} />
          </Field>
          <Field label="Minutes" error={tried ? errors.minutes : undefined}>
            <Input type="number" min={5} step={5} value={form.minutes} onChange={set('minutes')} />
          </Field>
        </div>
        <Field label="Project">
          <Select value={form.projectId} onChange={set('projectId')}>
            <option value="">No project</option>
            {projects.list
              .filter((p) => p.status !== 'done')
              .map((p) => (
                <option key={p.id} value={p.id}>
                  {p.key} · {p.title}
                </option>
              ))}
          </Select>
        </Field>
        <Field label="Notes">
          <Textarea
            rows={3}
            value={form.description}
            onChange={set('description')}
            placeholder="What it’s about (optional)"
          />
        </Field>
      </form>
    </Dialog>
  );
}

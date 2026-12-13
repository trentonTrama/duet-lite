import {
  getConversationOptions,
  getMeetingOptions,
  getScheduleOptions,
  getTaskOptions,
  listConversationMessagesOptions,
} from '@duet-lite/contract/react-query';
import type { Run } from '@duet-lite/contract/types';
import type { QueryClient } from '@tanstack/react-query';

export interface RunNote {
  title: string;
  body: string;
  /** The page it's about: no notification while you're reading it. */
  place: string;
  /** Where clicking it goes: Claude's answer. */
  to: string;
}

// Runs that answer you, once they end. Checking a plan and compacting are duet-lite's own work.
// The desktop app decides the same for its own notifications (apps/desktop/src/notify.ts).
const quietKinds = new Set<string>(['plan-check', 'compact']);
const ended = new Set<string>(['done', 'failed']);
export const answers = (run: Run) => ended.has(run.status) && !quietKinds.has(run.kind);

/** Markdown as one plain line, short enough for a notification, as today's `plainSnippet`. */
function plainSnippet(text: string): string {
  return text
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/^\s*([-*+]|\d+[.)]|#+|>)\s+/gm, '')
    .replace(/[*_`|]+/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 160);
}

/** Today's browser wording: what happened, on which TODO, and the start of what Claude wrote. */
export async function describeRun(client: QueryClient, run: Run): Promise<RunNote> {
  // What can't be read leaves a shorter notification, not none.
  const read = <T>(answer: Promise<T>) => answer.catch(() => null);
  const { taskId, scheduleId, meetingId, conversationId } = run;
  const [task, schedule, meeting, conversation, messages] = await Promise.all([
    taskId === null ? null : read(client.query(getTaskOptions({ path: { taskId } }))),
    scheduleId === null ? null : read(client.query(getScheduleOptions({ path: { scheduleId } }))),
    meetingId === null ? null : read(client.query(getMeetingOptions({ path: { meetingId } }))),
    conversationId === null
      ? null
      : read(client.query(getConversationOptions({ path: { conversationId } }))),
    // Read afresh: the reply was saved after any copy held here.
    conversationId === null
      ? null
      : read(
          client.query({
            ...listConversationMessagesOptions({ path: { conversationId } }),
            staleTime: 0,
          }),
        ),
  ]);
  const failed = run.status === 'failed';
  const reply = messages?.findLast((message) => message.runId === run.id);
  const body = plainSnippet(reply?.body ?? (failed ? (run.error ?? '') : ''));

  const place =
    taskId !== null
      ? `/t/${String(taskId)}`
      : meetingId !== null
        ? `/c/${String(meetingId)}`
        : conversationId !== null
          ? `/conversations/${String(conversationId)}`
          : scheduleId !== null
            ? `/s/${String(scheduleId)}`
            : '/';
  const to =
    taskId !== null && conversationId !== null ? `${place}/c/${String(conversationId)}` : place;
  const name = task?.title ?? meeting?.title ?? conversation?.title ?? '';
  const title =
    scheduleId !== null
      ? `Scheduled run ${failed ? 'failed' : 'finished'}: ${schedule?.title ?? (name || 'a schedule')}`
      : [
          [
            failed ? 'Claude hit an error' : 'Claude replied',
            taskId === null ? '' : `#${String(taskId)}`,
          ]
            .filter(Boolean)
            .join(' · '),
          name,
        ]
          .filter(Boolean)
          // "· #12 Plan the offsite", as today; with no number, "· Weekly sync".
          .join(taskId === null ? ' · ' : ' ');
  return { title, body, place, to };
}

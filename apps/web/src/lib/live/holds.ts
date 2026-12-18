import type { ChangedEvent, Run } from '@duet-lite/contract/types';
import type { QueryKey } from '@tanstack/react-query';

type Resource = ChangedEvent['resource'];

// Which answers may hold each kind of thing, by what the operation returns, the end of its name:
// `getTask`, `listProjectTasks` and `listSubtasks` all give tasks. Some show another kind too: a
// TODO counts its conversations, documents, plan steps, questions and approvals, and shows its
// latest message; a project counts its tasks; a conversation shows its latest message. Web links
// aren't stored but found in messages and documents, and a project's folder gives its files.
const holders: Record<Resource, RegExp> = {
  task: /(tasks?|projects?)$/i,
  'task-link': /tasklinks?$/i,
  conversation: /(conversations?|tasks?)$/i,
  message: /(messages?|conversations?|tasks?|weblinks)$/i,
  agent: /agents?$/i,
  document: /(documents?|documentcontent|tasks?|weblinks)$/i,
  'plan-step': /(plansteps?|tasks?)$/i,
  question: /(questions?|tasks?)$/i,
  project: /(projects?|contextfiles?)$/i,
  // A person counts their meetings and open action items.
  meeting: /(meetings?|people|person)$/i,
  'meeting-series': /meetingseries$/i,
  agenda: /agendas?$/i,
  'agenda-item': /agendaitems?$/i,
  'action-item': /(actionitems?|people|person)$/i,
  'calendar-sync': /calendarsyncs?$/i,
  run: /(runs?|runlog)$/i,
  approval: /(approvals?|tasks?)$/i,
  schedule: /schedules?$/i,
  prompt: /prompts?$/i,
  memory: /(memory|memories|memorypreview)$/i,
  person: /(people|person)$/i,
  settings: /settings$/i,
};

// The ids an event names, besides its own: what it belongs to. Null there means it belongs to none.
const parents = ['taskId', 'meetingId', 'conversationId'] as const;
const isParent = (key: string): key is (typeof parents)[number] =>
  (parents as readonly string[]).includes(key);

// `plan-step` is `planStepId` in a path.
const ownKey = (resource: Resource) =>
  `${resource.replace(/-(\w)/g, (_, letter: string) => letter.toUpperCase())}Id`;

/** What shows whether a run is going: a TODO, conversation or meeting's own, a project's counts. */
export const runOwners = /(tasks?|conversations?|meetings?|projects?)$/i;

/**
 * Whether a query's answer may hold what changed, so it must be read again. A query for one
 * thing, or for what belongs to one thing, is left alone when the event names another.
 */
export function holds(
  queryKey: QueryKey,
  event: ChangedEvent,
  holder = holders[event.resource],
): boolean {
  const [first] = queryKey;
  if (typeof first !== 'object' || first === null || !('_id' in first)) return false;
  const { _id, path } = first as { _id: unknown; path?: Record<string, unknown> };
  if (typeof _id !== 'string' || !holder.test(_id)) return false;
  return Object.entries(path ?? {}).every(([key, value]) => {
    const own = key === ownKey(event.resource);
    // No id means it could be several, so any of them.
    if (own && event.id === null) return true;
    if (!own && !isParent(key)) return true;
    const ids = [own ? event.id : null, isParent(key) ? event[key] : null];
    return ids.some((id) => id !== null && String(id) === String(value));
  });
}

/** A run's news, as the change it is: it carries the run, and what it belongs to. */
export const runChanged = (run: Run): ChangedEvent => ({
  type: 'changed',
  change: 'updated',
  resource: 'run',
  id: run.id,
  taskId: run.taskId,
  meetingId: run.meetingId,
  conversationId: run.conversationId,
});

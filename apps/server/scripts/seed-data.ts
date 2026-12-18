// Example data for development and tests: every record in the API spec's examples, so the server answers with
// what the contract shows. Never for the user's database: `npm run db:seed` refuses one that has anything in it.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import type * as Api from '@duet-lite/contract/types';
import { parse } from 'yaml';
import type { Database } from '../src/db/database.ts';
import { Prisma } from '../src/generated/prisma/client.ts';

const SPEC_FILE = path.resolve(import.meta.dirname, '../../../postman/specs/duet-lite-api.yaml');

type Media = { schema?: { $ref?: string; items?: { $ref?: string } }; example?: unknown };
type Operation = { responses: Record<string, { content?: Record<string, Media> }> };
type Spec = { paths: Record<string, Record<string, Operation>> };

let spec: Spec | undefined;

/**
 * Every record the spec's GET examples show for a schema, such as Task, without repeats: a task in a list and the
 * same task on its own are one record. The same records the mock serves (packages/contract/scripts/mock-spec.ts).
 */
export function examplesOf<T>(schema: string): T[] {
  // Parsed once: it's large, and the seed asks for every schema inside one transaction, which has a time limit.
  spec ??= parse(readFileSync(SPEC_FILE, 'utf8')) as Spec;
  const records = new Map<string, T>();
  for (const methods of Object.values(spec.paths)) {
    const media = methods.get?.responses['200']?.content?.['application/json'];
    const ref = media?.schema?.$ref ?? media?.schema?.items?.$ref;
    if (ref !== `#/components/schemas/${schema}` || media?.example === undefined) continue;
    for (const record of [media.example].flat()) records.set(JSON.stringify(record), record as T);
  }
  return [...records.values()];
}

// The spec's lists and objects are Json columns here.
const json = (value: unknown) => value as Prisma.InputJsonValue;
// Prisma wants a marker, not null, for a Json column with nothing in it.
const jsonOrNull = (value: unknown) => (value === null ? Prisma.DbNull : json(value));

/** The record without the fields the API works out, such as counts: they aren't stored. */
function stored<T extends object, K extends keyof T>(record: T, ...computed: K[]): Omit<T, K> {
  const keep = ([key]: [string, unknown]) => !(computed as PropertyKey[]).includes(key);
  return Object.fromEntries(Object.entries(record).filter(keep)) as Omit<T, K>;
}

/**
 * The same call, however its input's keys are ordered: the tool and its input as JSON with sorted keys, as the old
 * app matches an approval. Runs and safety (#38) owns this; the seed only needs each call to have one.
 */
function callKeyOf(tool: string, input: unknown): string {
  const sorted = (value: unknown): unknown =>
    Array.isArray(value)
      ? value.map(sorted)
      : value && typeof value === 'object'
        ? Object.fromEntries(
            Object.entries(value)
              .sort(([a], [b]) => (a < b ? -1 : 1))
              .map(([k, v]) => [k, sorted(v)]),
          )
        : value;
  return `${tool} ${JSON.stringify(sorted(input))}`;
}

/** A minute before, so a conversation read just before its last message counts as unread. */
const justBefore = (time: string) => new Date(Date.parse(time) - 60_000);

/** Adds the examples to an empty database. Throws if it has anything in it: the ids would collide. */
export async function seedDatabase(db: Database): Promise<void> {
  // Every table the seed writes to, settings included: it must never overwrite or mix with someone's data.
  const counts = await Promise.all([
    db.settings.count(),
    db.agent.count(),
    db.project.count(),
    db.prompt.count(),
    db.schedule.count(),
    db.task.count(),
    db.taskLink.count(),
    db.planStep.count(),
    db.question.count(),
    db.memory.count(),
    db.document.count(),
    db.conversation.count(),
    db.message.count(),
    db.meetingSeries.count(),
    db.meeting.count(),
    db.person.count(),
    db.calendarSync.count(),
    db.agenda.count(),
    db.agendaItem.count(),
    db.actionItem.count(),
    db.run.count(),
    db.approval.count(),
  ]);
  if (counts.some((count) => count > 0)) {
    throw new Error(
      'The database already has data. Seed an empty one: the examples keep their ids.',
    );
  }
  // One transaction: a seed that fails halfway leaves nothing behind.
  await db.$transaction(async (tx) => {
    await seedSettingsAndPeople(tx as Database);
    await seedMeetings(tx as Database);
    await seedWork(tx as Database);
    await seedAgendas(tx as Database);
    await seedRuns(tx as Database);
  });
}

async function seedSettingsAndPeople(db: Database) {
  const [settings] = examplesOf<Api.Settings>('Settings');
  if (settings) await db.settings.create({ data: settings });
  await db.agent.createMany({
    data: examplesOf<Api.Agent>('Agent').map((agent) => ({
      ...agent,
      isBuiltIn: agent.handle === 'claude',
    })),
  });
  await db.project.createMany({
    data: examplesOf<Api.Project>('Project').map((project) => stored(project, 'counts')),
  });
  await db.prompt.createMany({ data: examplesOf<Api.Prompt>('Prompt') });
}

// Tasks, schedules and conversations point at each other, so the links that go round are set last.
async function seedWork(db: Database) {
  const schedules = examplesOf<Api.Schedule>('Schedule');
  await db.schedule.createMany({
    data: schedules.map((schedule) => ({
      ...stored(schedule, 'cronDescription', 'cronError'),
      conversationId: null,
    })),
  });
  const tasks = examplesOf<Api.Task>('Task').sort((a, b) => a.id - b.id);
  await db.task.createMany({
    data: tasks.map((task) => ({
      ...stored(task, 'isUnread', 'snippet', 'activeRunId', 'lastRunStatus', 'counts'),
      conversationId: null,
    })),
  });

  const conversations = examplesOf<Api.Conversation>('Conversation');
  await db.conversation.createMany({
    data: conversations.map(
      ({ id, projectId, taskId, meetingId, title, isArchived, isUnread, ...times }) => ({
        id,
        projectId,
        taskId,
        meetingId,
        title,
        isArchived,
        createdAt: times.createdAt,
        updatedAt: times.updatedAt,
        lastMessageAt: times.lastMessageAt,
        lastReadAt: isUnread ? justBefore(times.lastMessageAt) : times.lastMessageAt,
      }),
    ),
  });
  await db.conversationAgent.createMany({
    data: conversations.flatMap(({ id, agentIds }) =>
      agentIds.map((agentId, position) => ({ conversationId: id, agentId, position })),
    ),
  });
  await db.conversationTag.createMany({
    data: conversations.flatMap(({ id, tags }) =>
      tags.map((tag) => ({ ...tag, conversationId: id })),
    ),
  });
  // With its time from the example: Prisma would otherwise set updatedAt to now.
  for (const { id, conversationId, updatedAt } of tasks) {
    if (conversationId !== null)
      await db.task.update({ where: { id }, data: { conversationId, updatedAt } });
  }
  for (const { id, conversationId, updatedAt } of schedules) {
    if (conversationId !== null)
      await db.schedule.update({ where: { id }, data: { conversationId, updatedAt } });
  }

  await db.memory.createMany({ data: examplesOf<Api.Memory>('Memory') });
  await db.taskLink.createMany({ data: examplesOf<Api.TaskLink>('TaskLink') });
  await db.planStep.createMany({ data: examplesOf<Api.PlanStep>('PlanStep') });
  await db.question.createMany({ data: examplesOf<Api.Question>('Question') });
  await db.document.createMany({
    data: examplesOf<Api.Document>('Document').map((document) => ({
      ...document,
      // The record only: no file is written, so reading its content finds nothing.
      path: documentPath(document),
    })),
  });
}

function documentPath({ taskId, meetingId, conversationId, name }: Api.Document): string {
  if (taskId !== null) return `tasks/${taskId}/${name}`;
  if (meetingId !== null) return `meetings/${meetingId}/${name}`;
  return `conversations/${String(conversationId)}/${name}`;
}

// A meeting from the calendar keeps what the calendar said in its `synced…` columns. The user's own columns are
// empty, since the user hasn't changed anything.
async function seedMeetings(db: Database) {
  await db.meetingSeries.createMany({ data: examplesOf<Api.MeetingSeries>('MeetingSeries') });
  await db.meeting.createMany({
    data: examplesOf<Api.Meeting>('Meeting').map((meeting) => {
      const { title, startsAt, endsAt, description, location, joinUrl, attendees, recording } =
        meeting;
      const fields = { title, startsAt, endsAt, description, location, joinUrl };
      const synced = {
        syncedTitle: title,
        syncedStartsAt: startsAt,
        syncedEndsAt: endsAt,
        syncedDescription: description,
        syncedLocation: location,
        syncedJoinUrl: joinUrl,
      };
      return {
        ...stored(
          meeting,
          'isUnread',
          'activeRunId',
          ...(Object.keys(fields) as (keyof typeof fields)[]),
        ),
        ...(meeting.source === 'calendar' ? synced : fields),
        attendees: json(attendees),
        recording: jsonOrNull(recording),
      };
    }),
  });
  await seedPeople(db);
}

// Each meeting's people are the examples with an attendee's email, as a sync would find them.
async function seedPeople(db: Database) {
  const people = examplesOf<Api.Person>('Person');
  await db.person.createMany({
    data: people.map((person) =>
      stored(person, 'meetingCount', 'openActionItemCount', 'lastMetAt'),
    ),
  });
  for (const { id, attendees } of examplesOf<Api.Meeting>('Meeting')) {
    const emails = new Set(attendees.filter((a) => !a.isSelf).map((a) => a.email));
    const data = people
      .filter((person) => emails.has(person.email))
      .map((person) => ({ meetingId: id, personId: person.id }));
    await db.meetingPerson.createMany({ data });
  }
}

async function seedAgendas(db: Database) {
  await db.agenda.createMany({ data: examplesOf<Api.Agenda>('Agenda') });
  await db.agendaItem.createMany({ data: examplesOf<Api.AgendaItem>('AgendaItem') });
  await db.actionItem.createMany({ data: examplesOf<Api.ActionItem>('ActionItem') });
}

// A run that makes an approved call points at its approval, which points at the run that asked for it.
async function seedRuns(db: Database) {
  const runs = examplesOf<Api.Run>('Run');
  await db.run.createMany({
    data: runs.map(({ changedDocumentIds, environment, usage, resume, ...run }) => ({
      ...run,
      approvalId: null,
      changedDocumentIds: json(changedDocumentIds),
      environment: jsonOrNull(environment),
      usage: json(usage),
      resume: jsonOrNull(resume),
    })),
  });
  await db.message.createMany({ data: examplesOf<Api.Message>('Message') });
  await db.approval.createMany({
    data: examplesOf<Api.Approval>('Approval').map((approval) => ({
      ...approval,
      input: json(approval.input),
      callKey: callKeyOf(approval.tool, approval.input),
    })),
  });
  for (const { id, approvalId } of runs) {
    if (approvalId !== null) await db.run.update({ where: { id }, data: { approvalId } });
  }
  // After the runs: a sync points at the run that read the calendar.
  await db.calendarSync.createMany({ data: examplesOf<Api.CalendarSync>('CalendarSync') });
}

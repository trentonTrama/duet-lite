// The seed: the spec's examples, stored as the contract shows them.
import type * as Api from '@duet-lite/contract/types';
import { expect, test } from 'vitest';
import { examplesOf, seedDatabase } from '../scripts/seed-data.ts';
import { testDatabase } from './database.ts';

// Each stored resource, and how to read one of its rows by id. Computed fields, such as counts, aren't stored.
type Row = Record<string, unknown> | null;
const { db } = await testDatabase();
const TABLES: Record<string, (id: number) => Promise<Row>> = {
  Project: (id) => db.project.findUnique({ where: { id } }),
  Task: (id) => db.task.findUnique({ where: { id } }),
  TaskLink: (id) => db.taskLink.findUnique({ where: { id } }),
  PlanStep: (id) => db.planStep.findUnique({ where: { id } }),
  Question: (id) => db.question.findUnique({ where: { id } }),
  Document: (id) => db.document.findUnique({ where: { id } }),
  Meeting: (id) => db.meeting.findUnique({ where: { id } }).then(asTheUserSees),
  MeetingSeries: (id) => db.meetingSeries.findUnique({ where: { id } }),
  CalendarSync: (id) => db.calendarSync.findUnique({ where: { id } }),
  Agenda: (id) => db.agenda.findUnique({ where: { id } }),
  AgendaItem: (id) => db.agendaItem.findUnique({ where: { id } }),
  ActionItem: (id) => db.actionItem.findUnique({ where: { id } }),
  Conversation: (id) => db.conversation.findUnique({ where: { id } }),
  Message: (id) => db.message.findUnique({ where: { id } }),
  Agent: (id) => db.agent.findUnique({ where: { id } }),
  Run: (id) => db.run.findUnique({ where: { id } }),
  Approval: (id) => db.approval.findUnique({ where: { id } }),
  Schedule: (id) => db.schedule.findUnique({ where: { id } }),
  Prompt: (id) => db.prompt.findUnique({ where: { id } }),
  Memory: (id) => db.memory.findUnique({ where: { id } }),
  Person: (id) => db.person.findUnique({ where: { id } }),
};

// What the API works out rather than stores, and what the database keeps elsewhere (a conversation's agents and
// tags): every other field in an example must be a column.
const NOT_COLUMNS = [
  'counts',
  'isUnread',
  'blurb',
  'snippet',
  'replyCount',
  'activeRunId',
  'lastRunStatus',
  'cronDescription',
  'cronError',
  'agentIds',
  'tags',
  'meetingCount',
  'openActionItemCount',
  'lastMetAt',
];

// What the calendar said, unless the user changed it: what the API will answer with.
function asTheUserSees(row: Row): Row {
  if (!row) return row;
  const fields = ['title', 'startsAt', 'endsAt', 'description', 'location', 'joinUrl'];
  const synced = (field: string) => row[`synced${field[0]?.toUpperCase()}${field.slice(1)}`];
  return { ...row, ...Object.fromEntries(fields.map((f) => [f, row[f] ?? synced(f)])) };
}

// Times come back as Dates, and the spec writes them without milliseconds.
const comparable = (value: unknown) =>
  value instanceof Date ? value.toISOString().replace('.000Z', 'Z') : value;

await seedDatabase(db);

test.each(Object.keys(TABLES))(
  'stores every %s in the examples, as the spec shows it',
  async (schema) => {
    const examples = examplesOf<{ id: number } & Record<string, unknown>>(schema);
    expect(examples.length).toBeGreaterThan(0);
    for (const example of examples) {
      const row = await TABLES[schema]?.(example.id);
      expect(row, `${schema} ${example.id}`).toBeTruthy();
      const keys = Object.keys(example).filter((key) => !NOT_COLUMNS.includes(key));
      expect(
        keys.filter((key) => !(row && key in row)),
        `${schema} ${example.id}`,
      ).toEqual([]);
      const fromRow = Object.fromEntries(keys.map((key) => [key, comparable(row?.[key])]));
      expect(fromRow, `${schema} ${example.id}`).toEqual(
        Object.fromEntries(keys.map((key) => [key, example[key]])),
      );
    }
  },
);

test('stores the settings', async () => {
  const [settings] = examplesOf<Api.Settings>('Settings');
  // `arePeopleLinked` isn't a setting the API has: it's the server's own note that it linked old meetings' people.
  const row = await db.settings.findUnique({
    where: { id: 1 },
    omit: { id: true, arePeopleLinked: true },
  });
  expect(row).toEqual(settings);
});

test("stores each conversation's agents, in order, its tags, and whether it's unread", async () => {
  for (const example of examplesOf<Api.Conversation>('Conversation')) {
    const row = await db.conversation.findUniqueOrThrow({
      where: { id: example.id },
      include: { agents: { orderBy: { position: 'asc' } }, tags: { orderBy: { id: 'asc' } } },
    });
    expect(row.agents.map(({ agentId }) => agentId)).toEqual(example.agentIds);
    expect(
      row.tags.map(({ resource, resourceId, section, quote }) => ({
        resource,
        resourceId,
        section,
        quote,
      })),
    ).toEqual(example.tags);
    expect(row.lastReadAt < row.lastMessageAt).toBe(example.isUnread);
  }
});

test('marks Claude, and only Claude, as built in', async () => {
  const builtIn = await db.agent.findMany({ where: { isBuiltIn: true }, select: { handle: true } });
  expect(builtIn).toEqual([{ handle: 'claude' }]);
});

test('refuses a database that already has data, and changes nothing', async () => {
  const before = await db.task.count();
  await expect(seedDatabase(db)).rejects.toThrow(/already has data/);
  expect(await db.task.count()).toBe(before);
});

test('refuses a database that has only settings, and keeps them', async () => {
  const { db: other } = await testDatabase();
  await other.settings.create({ data: { aboutMe: 'I run the choir.' } });
  await expect(seedDatabase(other)).rejects.toThrow(/already has data/);
  expect(await other.settings.findUnique({ where: { id: 1 } })).toMatchObject({
    aboutMe: 'I run the choir.',
  });
  expect(await other.agent.count()).toBe(0);
});

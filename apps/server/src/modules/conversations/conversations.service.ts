// Conversations: standing alone, or belonging to a task or a meeting (never both), with their agents and tags.
import type {
  Conversation,
  ConversationCreate,
  ConversationUpdate,
  ServerEvent,
  TaggedResource,
} from '@duet-lite/contract/types';
import type { Database } from '../../db/database.ts';
import { ApiError } from '../../http/errors.ts';
import { changed, type Events } from '../../http/events.ts';
import { agentsRepository } from './agents.repository.ts';
import { titledPost } from './posts.ts';
import { type Answerer, noAnswerer } from './messages.service.ts';
import { checkTags, tagEvents } from './tags.service.ts';
import { writerOf, type Caller } from './writer.ts';
import {
  conversationsRepository,
  type ConversationFilter,
  type ConversationRow,
  type FirstMessage,
} from './conversations.repository.ts';

type Parent = { taskId: number; meetingId: null } | { taskId: null; meetingId: number };

/** How much of the opening post and of the latest message a list shows. */
const SNIPPET_LENGTH = 200;
/** `lastReadAt` for a conversation with nothing read: any message is newer. */
const NEVER_READ = new Date(0);

/** The start of a message, on one line. */
const startOf = (body: string | null | undefined) =>
  body?.replace(/\s+/g, ' ').trim().slice(0, SNIPPET_LENGTH) || null;

function toConversation(row: ConversationRow): Conversation {
  return {
    id: row.id,
    projectId: row.projectId,
    taskId: row.taskId,
    meetingId: row.meetingId,
    title: row.title,
    agentIds: row.agents.map(({ agentId }) => agentId),
    tags: row.tags as Conversation['tags'],
    isUnread: row.lastMessageAt > row.lastReadAt,
    isArchived: row.isArchived,
    blurb: startOf(row.opening),
    snippet: startOf(row.messages[0]?.body),
    replyCount: row.replyCount,
    activeRunId: row.runs[0]?.id ?? null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    lastMessageAt: row.lastMessageAt.toISOString(),
  };
}

const notFound = (what: string) => new ApiError(404, 'not_found', `There is no such ${what}.`);
const badRequest = (message: string, details: Record<string, unknown> = {}) =>
  new ApiError(400, 'bad_request', message, details);
const forbidden = (message: string) => new ApiError(403, 'forbidden', message);

/** Prisma's error for a row that went away between reading it and writing it. */
const isGone = (error: unknown) =>
  error instanceof Error && 'code' in error && error.code === 'P2025';

/** A write to a conversation deleted meanwhile answers 404, like one that was never there. */
async function unlessGone<T>(write: () => Promise<T>): Promise<T> {
  try {
    return await write();
  } catch (error) {
    if (isGone(error)) throw notFound('conversation');
    throw error;
  }
}

/** Who the conversation's events are about: itself, and what it belongs to. */
const changeOf = (change: 'created' | 'updated' | 'deleted', row: ConversationRow) =>
  changed({
    change,
    resource: 'conversation',
    id: row.id,
    taskId: row.taskId,
    meetingId: row.meetingId,
    conversationId: row.id,
  });

export function conversationsService(
  db: Database,
  events: Events,
  answerer: Answerer = noAnswerer,
  /** Before a conversation is deleted: its runs stop, so none goes on answering in something that's gone. */
  deleting: (conversationId: number) => Promise<void> = () => Promise.resolve(),
) {
  const repo = conversationsRepository(db);
  const agents = agentsRepository(db);

  async function find(id: number): Promise<ConversationRow> {
    const row = await repo.find(id);
    if (!row) throw notFound('conversation');
    return row;
  }

  async function list(filter: ConversationFilter): Promise<Conversation[]> {
    return (await repo.list(filter)).map(toConversation);
  }

  async function checkProject(projectId: number | null | undefined): Promise<void> {
    if (typeof projectId === 'number' && !(await repo.isProject(projectId))) {
      throw badRequest('There is no such project.', { projectId });
    }
  }

  /** The agents, each once, in the order given. Every one must exist, and there must be one. */
  async function checkAgents(agentIds: number[]): Promise<number[]> {
    const unique = [...new Set(agentIds)];
    if (unique.length === 0) throw badRequest('A conversation needs at least one agent.');
    const found = await repo.existingAgents(unique);
    const missing = unique.filter((id) => !found.has(id));
    if (missing.length > 0) throw badRequest('Some of those agents don’t exist.', { missing });
    return unique;
  }

  async function create(
    caller: Caller,
    input: ConversationCreate,
    parent: Parent | null,
    parentProjectId: number | null,
  ): Promise<Conversation> {
    const writer = await writerOf(caller, (id) => repo.findRun(id));
    // A run changes only what it's working on: it may start a conversation about its own task or meeting.
    if (writer.run) {
      const ownsIt =
        parent !== null &&
        (parent.taskId !== null
          ? writer.run.taskId === parent.taskId
          : writer.run.meetingId === parent.meetingId);
      if (!ownsIt) throw forbidden('A run can only start conversations about its own work.');
    }
    await checkProject(input.projectId);
    const agentIds = await checkAgents(input.agentIds ?? [await agents.claudeId()]);
    const tags = await checkTags(db, input.tags ?? []);
    const now = new Date();
    let message: FirstMessage | null = null;
    if (input.body !== undefined) {
      if (input.body.trim() === '') throw badRequest('The first message can’t be blank.');
      const { author, agentId, runId } = writer;
      message = {
        author,
        agentId,
        runId,
        kind: input.kind ?? 'message',
        ...(author === 'agent' ? titledPost(input.body) : { title: null, body: input.body }),
        createdAt: now,
      };
    }
    const { conversation } = await events.afterSave(
      () =>
        repo.create({
          title: input.title ?? null,
          projectId: input.projectId !== undefined ? input.projectId : parentProjectId,
          taskId: parent?.taskId ?? null,
          meetingId: parent?.meetingId ?? null,
          agentIds,
          tags,
          // The user has read what they wrote. A message an agent starts with is new to them.
          lastReadAt: message && writer.author !== 'user' ? NEVER_READ : now,
          lastMessageAt: now,
          message,
        }),
      ({ conversation: row, messageId }): ServerEvent[] => [
        changeOf('created', row),
        ...(messageId === null
          ? []
          : [
              changed({
                change: 'created',
                resource: 'message',
                id: messageId,
                taskId: row.taskId,
                meetingId: row.meetingId,
                conversationId: row.id,
              }),
            ]),
      ],
    );
    if (message) await answerer.answer({ ...message, conversationId: conversation.id });
    return toConversation(conversation);
  }

  return {
    list: (isArchived: boolean | undefined) => list(isArchived === undefined ? {} : { isArchived }),

    async listForTask(taskId: number): Promise<Conversation[]> {
      if (!(await repo.findTask(taskId))) throw notFound('task');
      return list({ taskId });
    },

    async listForMeeting(meetingId: number): Promise<Conversation[]> {
      if (!(await repo.findMeeting(meetingId))) throw notFound('meeting');
      return list({ meetingId });
    },

    async listForProject(projectId: number): Promise<Conversation[]> {
      if (!(await repo.isProject(projectId))) throw notFound('project');
      return list({ projectId });
    },

    /** The ones tagged with something, such as a person. Whether it exists is the caller's to check. */
    listTagged: (resource: TaggedResource, resourceId: number): Promise<Conversation[]> =>
      list({ tagged: { resource, resourceId } }),

    get: async (id: number): Promise<Conversation> => toConversation(await find(id)),

    create: (caller: Caller, input: ConversationCreate) => create(caller, input, null, null),

    async createForTask(caller: Caller, taskId: number, input: ConversationCreate) {
      const task = await repo.findTask(taskId);
      if (!task) throw notFound('task');
      return create(caller, input, { taskId, meetingId: null }, task.projectId);
    },

    async createForMeeting(caller: Caller, meetingId: number, input: ConversationCreate) {
      const meeting = await repo.findMeeting(meetingId);
      if (!meeting) throw notFound('meeting');
      return create(caller, input, { taskId: null, meetingId }, meeting.projectId);
    },

    async update(id: number, change: ConversationUpdate): Promise<Conversation> {
      await find(id);
      await checkProject(change.projectId);
      const agentIds = change.agentIds && (await checkAgents(change.agentIds));
      const tags = change.tags && (await checkTags(db, change.tags));
      const { title, projectId, isArchived, isUnread } = change;
      const row = await events.afterSave(
        () =>
          unlessGone(() =>
            repo.update(id, {
              title,
              projectId,
              isArchived,
              // Read up to now, or not read at all, so the latest message counts as new.
              lastReadAt: isUnread === undefined ? undefined : isUnread ? NEVER_READ : new Date(),
              agentIds,
              tags,
            }),
          ),
        (saved) => [changeOf('updated', saved)],
      );
      return toConversation(row);
    },

    async remove(id: number): Promise<void> {
      const row = await find(id);
      await deleting(id);
      await events.afterSave(
        () => unlessGone(() => repo.remove(id)),
        (retagged) => [changeOf('deleted', row), ...tagEvents(retagged)],
      );
    },
  };
}

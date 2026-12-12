// Agents: each is Claude, with its own name, handle and instructions. Add, change, turn off. Claude itself is
// always there, and can't be deleted.
import type { Agent, AgentCreate, AgentUpdate } from '@duet-lite/contract/types';
import type { Database } from '../../db/database.ts';
import { ApiError } from '../../http/errors.ts';
import { changed, type Events } from '../../http/events.ts';
import { agentsRepository, type AgentFields } from './agents.repository.ts';

interface AgentRow {
  id: number;
  handle: string;
  name: string;
  description: string;
  instructions: string;
  isEnabled: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const notFound = () => new ApiError(404, 'not_found', 'There is no such agent.');
const handleTaken = (handle: string) =>
  new ApiError(409, 'conflict', `Another agent is already @${handle}.`, { handle });

function toAgent(row: AgentRow): Agent {
  const { id, handle, name, description, instructions, isEnabled } = row;
  return {
    ...{ id, handle, name, description, instructions, isEnabled },
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

const eventOf = (change: 'created' | 'updated' | 'deleted', id: number) => [
  changed({ change, resource: 'agent', id }),
];

/** Prisma's error for a unique value already taken: the handle, by a request that got there first. */
const isTaken = (error: unknown) =>
  error instanceof Error && 'code' in error && error.code === 'P2002';
/** Prisma's error for a row that went away between reading it and writing it. */
const isGone = (error: unknown) =>
  error instanceof Error && 'code' in error && error.code === 'P2025';

/** Only the fields the spec allows, with a name that isn't blank. */
function fieldsOf(input: AgentUpdate): AgentFields {
  const { handle, name, description, instructions, isEnabled } = input;
  if (name?.trim() === '') throw new ApiError(400, 'bad_request', 'An agent needs a name.');
  return { handle, name, description, instructions, isEnabled };
}

export function agentsService(db: Database, events: Events) {
  const repo = agentsRepository(db);

  async function find(id: number): Promise<AgentRow & { isBuiltIn: boolean }> {
    const row = await repo.find(id);
    if (!row) throw notFound();
    return row;
  }

  /** Saves, answering 409 if the handle was taken meanwhile and 404 if the agent was deleted. */
  async function save(write: () => Promise<AgentRow>, handle: string | undefined) {
    try {
      return await write();
    } catch (error) {
      if (isTaken(error)) throw handleTaken(handle ?? '');
      if (isGone(error)) throw notFound();
      throw error;
    }
  }

  return {
    async list(): Promise<Agent[]> {
      // Every copy starts with Claude: added the first time the agents are read, if it isn't there. Nothing
      // can have shown the agents before then, so there's no one to tell.
      await repo.claudeId();
      return (await repo.list()).map(toAgent);
    },

    get: async (id: number): Promise<Agent> => toAgent(await find(id)),

    async create(input: AgentCreate): Promise<Agent> {
      const fields = { ...fieldsOf(input), handle: input.handle, name: input.name };
      if (await repo.isHandleTaken(fields.handle)) throw handleTaken(fields.handle);
      const row = await events.afterSave(
        () => save(() => repo.create(fields), fields.handle),
        (saved) => eventOf('created', saved.id),
      );
      return toAgent(row);
    },

    async update(id: number, change: AgentUpdate): Promise<Agent> {
      await find(id);
      const fields = fieldsOf(change);
      if (fields.handle !== undefined && (await repo.isHandleTaken(fields.handle, id))) {
        throw handleTaken(fields.handle);
      }
      const row = await events.afterSave(
        () => save(() => repo.update(id, fields), fields.handle),
        () => eventOf('updated', id),
      );
      return toAgent(row);
    },

    /** Refused for Claude, and for an agent that has written or worked: turn those off instead. */
    async remove(id: number): Promise<void> {
      const agent = await find(id);
      if (agent.isBuiltIn) {
        throw new ApiError(409, 'conflict', 'Claude can’t be deleted. Turn it off instead.');
      }
      if (await repo.hasWork(id)) {
        throw new ApiError(
          409,
          'conflict',
          'This agent has written messages or done work. Turn it off instead.',
        );
      }
      await events.afterSave(
        async () => {
          try {
            return await repo.remove(id);
          } catch (error) {
            // A message or run added meanwhile: the schema keeps the agent.
            if (error instanceof Error && 'code' in error && error.code === 'P2003') {
              throw new ApiError(
                409,
                'conflict',
                'This agent has written messages or done work. Turn it off instead.',
              );
            }
            if (isGone(error)) throw notFound();
            throw error;
          }
        },
        // The conversations it was in have one agent fewer.
        (left) => [
          ...eventOf('deleted', id),
          ...left.map(({ id: conversationId, taskId, meetingId }) =>
            changed({
              change: 'updated',
              resource: 'conversation',
              id: conversationId,
              taskId,
              meetingId,
              conversationId,
            }),
          ),
        ],
      );
    },
  };
}

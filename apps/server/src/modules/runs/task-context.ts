// What every run on a task works with: where, which session it carries on, and what its system prompt says about
// the task, its project, memory, related tasks and documents. The wording is in prompts/task/ (task-prompts.ts).
import { existsSync, statSync } from 'node:fs';
import path from 'node:path';
import type { Run } from '@duet-lite/contract/types';
import type { Config } from '../../config.ts';
import type { Database } from '../../db/database.ts';
import * as prompts from '../../runner/task-prompts.ts';
import { userInstructions } from '../../runner/user-instructions.ts';
import { memoryPreview } from '../memories/memory-preview.ts';
import { listContextFiles } from '../projects/context-files.ts';

/** As many context files as the old app listed; Claude can list the folder for the rest. */
const CONTEXT_FILES_SHOWN = 80;
const OTHER_TASKS_SHOWN = 25;
const GIST_LENGTH = 160;

export type TaskRow = NonNullable<Awaited<ReturnType<typeof findTask>>>;

export function findTask(db: Database, id: number) {
  return db.task.findFirst({ where: { id, deletedAt: null } });
}

export const apiOf = (config: Config) => `http://127.0.0.1:${String(config.port)}`;

/** A TODO is on the user's list; a task a schedule made is Claude's to do. */
export function infoOf(task: TaskRow): prompts.TaskInfo {
  const { id, title, description } = task;
  return { id, title, description, isTodo: task.scheduleId === null };
}

/** Where a task's documents are on disk. */
const documentsFolder = (config: Config, taskId: number) =>
  path.join(config.dataFolder, 'tasks', String(taskId));

/** The session a run carries on, and the handoff a fresh one starts from. */
export interface Session {
  sessionId: string | null;
  handoff: string;
}

/**
 * The agent's session on the task: the latest one an earlier run of its had, unless a `fresh` run has moved it
 * on since. Then the next run starts a new session, from the handoff that run posted.
 */
export async function sessionOf(
  db: Database,
  run: Pick<Run, 'agentId'> & { id?: number },
  /** A task's session, a meeting's or a standalone conversation's: one per agent in each. */
  place: { taskId: number } | { meetingId: number } | { conversationId: number },
): Promise<Session> {
  const latest = await db.run.findFirst({
    where: {
      ...place,
      agentId: run.agentId,
      // Before this run, or, for none yet, the latest.
      ...(run.id === undefined ? {} : { id: { lt: run.id } }),
      // A failed run's session may never have been saved by Claude, so it can't be resumed (as the old app did).
      OR: [
        { kind: 'fresh', status: 'done' },
        { sessionId: { not: null }, status: { not: 'failed' } },
      ],
    },
    orderBy: { id: 'desc' },
  });
  if (!latest) return { sessionId: null, handoff: '' };
  if (latest.kind !== 'fresh' || latest.status !== 'done') {
    return { sessionId: latest.sessionId, handoff: '' };
  }
  const handoff = await db.message.findFirst({
    where: { runId: latest.id, kind: 'status' },
    select: { body: true },
  });
  return { sessionId: null, handoff: handoffIn(handoff?.body ?? '') };
}

/**
 * How a fresh run's message starts. The handoff follows it, and the next run starts from that. Written and read
 * through this one constant: rewording it would lose the handoffs already posted.
 */
export const FRESH_START =
  '**Started a fresh session.** Your next message opens a new Claude session that starts from this handoff summary:';
function handoffIn(body: string): string {
  return body.startsWith(FRESH_START) ? body.slice(FRESH_START.length).trim() : '';
}

/** The system prompt and folders of every run on a task, in the order the old app sent them. */
export async function taskSetting(config: Config, db: Database, task: TaskRow) {
  const api = apiOf(config);
  const info = infoOf(task);
  const folder = documentsFolder(config, task.id);
  const project = await projectOf(config, db, task);
  const parts = [
    prompts.systemHead(info, api),
    project?.note,
    await memoryOf(db, task, info, api),
    info.isTodo ? await relatedOf(config, db, task, info, api) : null,
    prompts.followUpNote({ ...info, parentId: task.parentId }, api),
    prompts.threadNote(),
    prompts.documentsNote(folder),
    // Last before the policy: the user's own additions refine everything above.
    await userInstructions(db, 'task'),
  ];
  const addDirs = [folder];
  if (project?.contextFolder && project.contextFolder !== task.cwd)
    addDirs.push(project.contextFolder);
  return {
    systemPrompt: parts.filter((part): part is string => Boolean(part)).join('\n\n'),
    addDirs,
  };
}

async function projectOf(config: Config, db: Database, task: TaskRow) {
  if (task.projectId === null) return null;
  const project = await db.project.findUnique({ where: { id: task.projectId } });
  if (!project) return null;
  const others = await db.task.findMany({
    where: { projectId: project.id, deletedAt: null, id: { not: task.id } },
    orderBy: { id: 'desc' },
    take: OTHER_TASKS_SHOWN,
    select: { id: true, status: true, title: true },
  });
  let context: prompts.ProjectInfo['context'] = null;
  let contextFolder: string | null = null;
  if (project.contextFolder) {
    // One that can't be listed is as good as gone to Claude: say so, rather than call it empty.
    const files = isFolder(project.contextFolder)
      ? await listContextFiles(db, project.id).catch(() => null)
      : null;
    const isFound = files !== null;
    if (isFound) contextFolder = project.contextFolder;
    context = {
      folder: project.contextFolder,
      isFound,
      files: (files ?? []).slice(0, CONTEXT_FILES_SHOWN).map((file) => file.path),
      isTruncated: (files ?? []).length > CONTEXT_FILES_SHOWN,
    };
  }
  const note = prompts.projectNote({
    key: project.key,
    title: project.title,
    status: project.status,
    brief: project.brief,
    tasksFolder: path.join(config.dataFolder, 'tasks'),
    context,
    others: others.map((other) => `- #${other.id} [${other.status}] ${other.title}`),
  });
  return { note, contextFolder };
}

/** What memory says, as the app previews it, then whether Claude may save more. */
async function memoryOf(db: Database, task: TaskRow, info: prompts.TaskInfo, api: string) {
  const preview = await memoryPreview(db, { taskId: task.id });
  const settings = await db.settings.findUnique({ where: { id: 1 } });
  const saving = prompts.memoryNote(
    {
      aboutMe: '',
      memories: [],
      notShown: 0,
      isAutoSaveOn: settings?.isMemoryAutoSaveOn ?? true,
      projectId: task.projectId,
    },
    info,
    api,
  );
  return [preview.text.trim(), saving].filter(Boolean).join('\n\n');
}

async function relatedOf(
  config: Config,
  db: Database,
  task: TaskRow,
  info: prompts.TaskInfo,
  api: string,
) {
  const links = await db.taskLink.findMany({
    where: { OR: [{ taskId: task.id }, { relatedTaskId: task.id }] },
    include: { task: true, relatedTask: true },
    orderBy: { id: 'asc' },
  });
  const linked = links
    .map((link) => (link.taskId === task.id ? link.relatedTask : link.task))
    .filter((other) => other.deletedAt === null)
    .map((other) => {
      const gist = other.description.replace(/\s+/g, ' ').trim().slice(0, GIST_LENGTH);
      const folder = documentsFolder(config, other.id);
      return `- #${other.id} [${other.status}] ${other.title}${gist ? ` — ${gist}` : ''} (folder: ${folder})`;
    });
  // The meetings it came up in: those whose agendas have an action item it does.
  const meetings = await db.meeting.findMany({
    where: { agenda: { actionItems: { some: { taskId: task.id } } } },
    orderBy: [{ startsAt: 'asc' }, { id: 'asc' }],
    select: { id: true, title: true },
  });
  return prompts.relatedNote(
    linked,
    meetings.map(
      (meeting) =>
        `- ${meeting.title ?? 'Untitled meeting'} (documents: ${path.join(config.dataFolder, 'meetings', String(meeting.id))})`,
    ),
    info,
    api,
  );
}

function isFolder(folder: string): boolean {
  try {
    return existsSync(folder) && statSync(folder).isDirectory();
  } catch {
    return false;
  }
}

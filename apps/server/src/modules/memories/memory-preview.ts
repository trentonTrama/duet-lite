// What a run gets from memory: the user's "about me", then the memories that apply to its task. The runner puts
// this in a run's prompt, and the app shows it as the preview, so both always say the same.
//
// This is prompt text: changing its wording changes what Claude does. Treat an edit like a logic change.
import type { MemoryPreview } from '@duet-lite/contract/types';
import type { Database } from '../../db/database.ts';
import { ApiError } from '../../http/errors.ts';

/** Characters of memories sent to a run, as the old app sent. "About me" is sent whole, on top. */
export const MEMORY_BUDGET = 12000;
/** One long memory mustn't crowd out the rest. */
const MAX_LINE_BODY = 700;

export interface MemoryFor {
  taskId?: number | undefined;
  projectId?: number | undefined;
}

/**
 * For a task, a task in a project, or, with neither, a task outside any project. Pinned memories come first,
 * then the project's own, then the most recently changed, until the budget is full.
 */
export async function memoryPreview(db: Database, target: MemoryFor = {}): Promise<MemoryPreview> {
  const projectId = await projectOf(db, target);
  const [settings, memories, projects] = await Promise.all([
    db.settings.findUnique({ where: { id: 1 } }),
    db.memory.findMany({
      where: { status: 'active', OR: [{ projectId: null }, ...(projectId ? [{ projectId }] : [])] },
      orderBy: [{ isPinned: 'desc' }, { updatedAt: 'desc' }, { id: 'desc' }],
    }),
    db.project.findMany({ select: { id: true, key: true } }),
  ]);
  const keyOf = new Map(projects.map((project) => [project.id, project.key]));
  // The project's own before the rest; the query already put pinned first and newest first.
  const rank = (memory: { isPinned: boolean; projectId: number | null }) =>
    memory.isPinned ? 0 : memory.projectId ? 1 : 2;
  memories.sort((a, b) => rank(a) - rank(b));

  const lines: string[] = [];
  const memoryIds: number[] = [];
  let used = 0;
  for (const memory of memories) {
    const body = memory.body.replace(/\s*\n\s*/g, ' ').slice(0, MAX_LINE_BODY);
    const tags = [
      `#${memory.id} ${memory.kind}`,
      ...(memory.projectId ? [keyOf.get(memory.projectId) ?? `project ${memory.projectId}`] : []),
      ...(memory.isPinned ? ['pinned'] : []),
    ].join(' · ');
    const line = `- [${tags}] **${memory.title}**${body && body !== memory.title ? `: ${body}` : ''}`;
    // Pinned memories are sent even when memory is full.
    // Each line with the newline after it.
    if (used + line.length + 1 > MEMORY_BUDGET && !memory.isPinned) break;
    lines.push(line);
    memoryIds.push(memory.id);
    used += line.length + 1;
  }

  const aboutMe = (settings?.aboutMe ?? '').trim();
  const parts: string[] = [];
  if (aboutMe) {
    parts.push(
      `## About the user\nWhat the user wants you to always know about them and how they work. Follow it.\n\n${aboutMe}`,
    );
  }
  if (lines.length > 0) {
    const left = memories.length - lines.length;
    const more = left
      ? `\n- … ${left} more not shown. Search them with GET /api/memories?search=<words>.`
      : '';
    parts.push(
      `## Memory\nDurable things learned on earlier tasks. Use them; they can go stale, so when something you find is newer, trust it and update the memory.\n\n${lines.join('\n')}${more}`,
    );
  }
  const text = parts.length > 0 ? `${parts.join('\n\n')}\n` : '';
  return {
    text,
    memoryIds,
    length: text.length,
    maxLength: MEMORY_BUDGET,
    availableCount: memories.length,
  };
}

async function projectOf(db: Database, { taskId, projectId }: MemoryFor): Promise<number | null> {
  if (taskId !== undefined) {
    const task = await db.task.findFirst({
      where: { id: taskId, deletedAt: null },
      select: { projectId: true },
    });
    if (!task) throw new ApiError(404, 'not_found', 'That task no longer exists.');
    return task.projectId;
  }
  if (projectId !== undefined) {
    if (!(await db.project.findUnique({ where: { id: projectId }, select: { id: true } }))) {
      throw new ApiError(404, 'not_found', 'That project no longer exists.');
    }
    return projectId;
  }
  return null;
}

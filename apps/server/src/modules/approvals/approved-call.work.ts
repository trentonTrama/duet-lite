// The run the user starts by approving a call: it asks Claude to make that exact call, once. The hook lets it
// through only in this run, while it runs (tool-checks.service.ts). Protected: a human reviews every change
// (CLAUDE.md).
import type { Config } from '../../config.ts';
import type { Database } from '../../db/database.ts';
import type { Events } from '../../http/events.ts';
import { approvedCallPrompt } from '../../runner/task-prompts.ts';
import type { RunWork } from '../../runner/work.ts';
import { toApproval } from './approvals.repository.ts';
import { failUnsent } from './approvals.service.ts';

export function approvedCallWork(config: Config, db: Database, events: Events): RunWork {
  return {
    async prepare(run) {
      const row =
        run.approvalId === null
          ? null
          : await db.approval.findUnique({ where: { id: run.approvalId } });
      if (row?.status !== 'approved' || row.sentByRunId !== run.id) {
        throw new Error(
          `Approval ${String(run.approvalId)} is ${row?.status ?? 'gone'}, so nothing was sent.`,
        );
      }
      const approval = toApproval(row);
      const task =
        run.taskId === null ? null : await db.task.findUnique({ where: { id: run.taskId } });
      // In the task's own session, as the old app did, so Claude knows what it's sending and why. Only a task's:
      // a session can only be resumed in the folder it started in, and only a task's is known here.
      const previous = task
        ? await db.run.findFirst({
            where: { taskId: task.id, sessionId: { not: null }, id: { not: run.id } },
            orderBy: { id: 'desc' },
          })
        : null;
      return {
        prompt: approvedCallPrompt(approval),
        systemPrompt: '',
        cwd: task?.cwd ?? config.defaultCwd,
        resumeSessionId: previous?.sessionId ?? null,
        addDirs: [],
        activity: `Sending approved ${approval.tool.split('__').pop() ?? approval.tool}…`,
      };
    },
    // However the run ended, an approval it didn't use is never left usable.
    ended: (run) => failUnsent(db, events, run.id),
  };
}

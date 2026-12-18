// The prompts of a task's runs, built from prompts/task/*.md. Each takes plain values, so the task runs can fill
// them from whatever the tasks module (#35) gives them, and each is snapshot-tested as it is sent.
//
// Calls to duet-lite's API in these prompts carry `$DUET_RUN_TOKEN`, the run's own token, which the run gets in
// its environment: the token is never written into a prompt, so it never ends up in a log or a transcript.
import { render, template } from './prompts.ts';

export interface TaskInfo {
  id: number;
  title: string;
  description: string;
  /** A TODO on the user's list, rather than a task a schedule made for Claude. */
  isTodo: boolean;
}

/** How many TODOs one run may add, as the prompt asks. */
const FOLLOW_UP_CAP = 8;
/** How many memories one reply may save, as the prompt asks. */
const MEMORY_SAVE_CAP = 3;
/** The document a lessons run writes. */
export const LESSONS_FILE = 'lessons-learned.md';

const t = (name: string) => `task/${name}`;
const optional = (text: string, prefix: string) => (text ? `${prefix}${text}` : '');

function taskIntro(task: TaskInfo): string {
  return render(t(task.isTodo ? 'intro-todo' : 'intro-task'), {
    taskId: task.id,
    title: task.title,
    description: optional(task.description, '\n\n'),
  });
}

/** What every run that picks up after a step, an answer or a sub-TODO checks before going on. */
const handoff = (): string => template(t('step-handoff'));

function planFormat(api: string, taskId: number): string {
  return render(t('plan-format'), { api, taskId });
}

/** The first run on a TODO, or a new look at it once it has a session (`again`). */
export function planPrompt(task: TaskInfo, api: string, again: boolean): string {
  return render(t('plan'), {
    intro: taskIntro(task),
    opening: template(t(again ? 'plan-opening-again' : 'plan-opening-new')),
    planFormat: planFormat(api, task.id),
  });
}

/** A task that isn't a TODO: one a schedule made, for Claude to do. */
export function startTaskPrompt(task: TaskInfo): string {
  return render(t('start-task'), { intro: taskIntro(task) });
}

/** Once a TODO is done. A session that knows the TODO doesn't need it introduced. */
export function lessonsPrompt(task: TaskInfo, hasSession: boolean, notes: string): string {
  return render(t('lessons'), {
    intro: hasSession ? '' : `${taskIntro(task)}\n\n`,
    notes: optional(notes, '\n\nMy wrap-up notes:\n\n'),
    lessonsFile: LESSONS_FILE,
  });
}

export const handoffPrompt = (): string => template(t('handoff'));

/** To a TODO's session, once a TODO inside it is done, so the plan hears about it. */
export function parentDonePrompt(
  child: { id: number; title: string },
  notes: string,
  hasPlan: boolean,
): string {
  return render(t('parent-done'), {
    taskId: child.id,
    title: child.title,
    notes: optional(notes, '\n\nWrap-up notes: '),
    next: hasPlan
      ? render(t('parent-done-plan'), { handoff: handoff() })
      : template(t('parent-done-no-plan')),
  });
}

/** A quiet check that the plan still matches the conversation. */
export function planCheckPrompt(reason: string = template(t('plan-check-conversation'))): string {
  return render(t('plan-check'), { reason });
}

export function approvedCallPrompt(approval: { id: number; tool: string; input: unknown }): string {
  return render(t('approved-call'), {
    approvalId: approval.id,
    tool: approval.tool,
    input: JSON.stringify(approval.input, null, 2),
  });
}

export function answersPrompt(answers: { question: string; answer: string }[]): string {
  const one = answers.length === 1;
  return render(t('answers'), {
    howMany: one ? 'an open question' : `${answers.length} open questions`,
    answers: answers.map(({ question, answer }) => `- "${question}" → ${answer}`).join('\n'),
    whatChanges: one ? 'this changes' : 'these change',
    handoff: handoff(),
  });
}

/** The plan step buttons: I did it, do it, it's ready, or a question about it. */
export function stepPrompt(
  action: 'continue' | 'run' | 'ready' | 'ask',
  step: string,
  notes: string,
): string {
  if (action === 'ask') return render(t('step-ask'), { step, question: notes });
  const mine = optional(notes, '\n\nMy notes: ');
  if (action === 'run') return render(t('step-run'), { step, notes: mine });
  return render(t(`step-${action}`), { step, notes: mine, handoff: handoff() });
}

/** A message in a thread: where it is, and the notes in it Claude hasn't seen. */
export function replyInThreadPrompt(reply: {
  thread: string;
  where: string;
  unsentNotes: string[];
  message: string;
}): string {
  return render(t('reply-in-thread'), {
    thread: reply.thread,
    where: reply.where,
    notes: optional(
      reply.unsentNotes.join('\n'),
      '\n\nMy earlier notes in this thread (not sent to you before):\n',
    ),
    message: reply.message,
  });
}

/** A message to a task with no session yet: a fresh start, or Claude turned on later. */
export function newSessionPrompt(task: TaskInfo, handoff: string, message: string): string {
  return render(t('new-session'), {
    intro: taskIntro(task),
    handoff: optional(handoff, '## Handoff from the previous session\n\n').concat(
      handoff ? '\n\n' : '',
    ),
    message,
  });
}

export function titlePrompt(description: string): string {
  return render(t('title'), { description: description.slice(0, 4000) });
}

// What every run on a task gets added to its system prompt, in this order.

export function systemHead(task: TaskInfo, api: string): string {
  return task.isTodo
    ? render(t('system-todo'), { taskId: task.id, planFormat: planFormat(api, task.id) })
    : render(t('system-task'), { taskId: task.id });
}

export interface ProjectInfo {
  key: string;
  title: string;
  status: string;
  brief: string;
  /** Where every task's documents are. */
  tasksFolder: string;
  /** The context folder: null if none, `isFound` false if it's gone. */
  context: { folder: string; isFound: boolean; files: string[]; isTruncated: boolean } | null;
  /** "#12 [open] Book the venue", newest first. */
  others: string[];
}

export function projectNote(project: ProjectInfo): string {
  const { context } = project;
  const contextFolder = !context
    ? ''
    : context.isFound
      ? `\n${render(t('project-context'), {
          folder: context.folder,
          files:
            context.files.length === 0
              ? '(empty)'
              : context.files.map((file) => `- ${file}`).join('\n') +
                (context.isTruncated ? '\n- … (more files; list the folder to see them all)' : ''),
        })}\n`
      : `\n${render(t('project-context-missing'), { folder: context.folder })}\n`;
  return render(t('project'), {
    key: project.key,
    title: project.title,
    status: project.status,
    tasksFolder: project.tasksFolder,
    brief: optional(project.brief.trim().slice(0, 6000), '\n### Project brief\n').concat(
      project.brief.trim() ? '\n' : '',
    ),
    contextFolder,
    others: project.others.length > 0 ? project.others.join('\n') : '(none yet)',
  });
}

export interface MemoryInfo {
  aboutMe: string;
  /** One line each, already chosen to fit. */
  memories: string[];
  /** How many more apply but were left out. */
  notShown: number;
  isAutoSaveOn: boolean;
  projectId: number | null;
}

export function memoryNote(memory: MemoryInfo, task: TaskInfo, api: string): string {
  const parts: string[] = [];
  if (memory.aboutMe) parts.push(render(t('about-user'), { aboutMe: memory.aboutMe }));
  if (memory.memories.length > 0) {
    parts.push(
      render(t('memories'), {
        memories: memory.memories.join('\n'),
        more:
          memory.notShown > 0 ? render(t('memories-more'), { count: memory.notShown, api }) : '',
      }),
    );
  }
  parts.push(
    memory.isAutoSaveOn
      ? render(t('memory-saving'), {
          api,
          taskId: task.id,
          project: memory.projectId === null ? '' : `, "projectId": ${memory.projectId}`,
          projectNote: memory.projectId === null ? '' : `${template(t('memory-saving-project'))}\n`,
          cap: MEMORY_SAVE_CAP,
        })
      : template(t('memory-off')),
  );
  return parts.join('\n\n');
}

/** Related TODOs: "#12 [open] Book the venue — gist (folder: …)", and the meetings it came up in. */
export function relatedNote(
  linked: string[],
  meetings: string[],
  task: TaskInfo,
  api: string,
): string {
  return render(t('related'), {
    linked:
      linked.length > 0
        ? `Linked to this TODO. Read their folders when they bear on this one, and keep things consistent:\n${linked.join('\n')}`
        : 'None linked yet.',
    meetings: optional(
      meetings.join('\n'),
      '\nMeetings where this came up (their summary and transcript are in their documents folders):\n',
    ).concat(meetings.length > 0 ? '\n' : ''),
    taskId: task.id,
    api,
  });
}

/** Adding TODOs: a follow-up may not add more. */
export function followUpNote(task: TaskInfo & { parentId: number | null }, api: string): string {
  if (task.parentId !== null) return render(t('follow-up-limit'), { parentId: task.parentId });
  return render(t('follow-up'), { cap: FOLLOW_UP_CAP, taskId: task.id, api });
}

export const threadNote = (): string => template(t('thread-note'));

export function documentsNote(folder: string): string {
  return render(t('documents'), { folder });
}

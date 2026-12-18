// What an agent is told in a conversation that stands alone: who it is in it, what it's about, and what was said
// since it last answered. Prompts are code: their wording is in prompts/conversation/.
import { render } from './prompts.ts';

const c = (name: string) => `conversation/${name}`;
/** How many TODOs one answer may add, as the prompt asks: the same as a task's follow-ups. */
const TASKS_CAP = 8;
/** What was said since an agent last answered: the latest messages, each cut short. */
const EARLIER_CAP = 20;
const EARLIER_LENGTH = 1500;
/** As much of a project's brief as a task's run gets. */
const BRIEF_LENGTH = 6000;
/** As much of the first message as naming a task reads of its description. */
const TITLE_INPUT = 4000;

export interface AgentInfo {
  handle: string;
  name: string;
  instructions: string;
}

export interface TagInfo {
  resource: string;
  resourceId: number;
  section: string | null;
  quote: string | null;
}

/** The project a conversation is filed under: its agents get its brief. */
export interface ProjectInfo {
  key: string;
  title: string;
  status: string;
  brief: string;
}

export interface SaidInfo {
  /** The agent's handle, or null for the user. */
  handle: string | null;
  kind: string;
  body: string;
}

/** The system prompt's own part: the policy and the rest come from the runner, as for every run. */
export function conversationSystem(input: {
  agent: AgentInfo;
  others: AgentInfo[];
  tags: TagInfo[];
  project: ProjectInfo | null;
  conversationId: number;
  folder: string;
  api: string;
}): string {
  const { agent, others, tags, project, api } = input;
  const agents = others.map((other) => `@${other.handle} (${other.name || other.handle})`);
  return [
    render(c('system'), {
      name: agent.name || agent.handle,
      handle: agent.handle,
      others: agents.length > 0 ? render(c('others'), { agents: agents.join(', ') }) : '',
    }),
    agentNote(agent.instructions),
    project ? projectNote(project) : null,
    tags.length > 0 ? render(c('tags'), { tags: tags.map(tagLine).join('\n'), api }) : null,
    render(c('add-tasks'), { cap: TASKS_CAP, conversationId: input.conversationId, api }),
    render(c('documents'), { folder: input.folder }),
  ]
    .filter((part): part is string => part !== null)
    .join('\n\n');
}

/**
 * The instructions the user wrote for an agent, if any. Every run of the agent's gets them: in a standalone
 * conversation and on a task alike.
 */
export function agentNote(instructions: string): string | null {
  const trimmed = instructions.trim();
  return trimmed ? render(c('agent'), { instructions: trimmed }) : null;
}

/** The project's brief, cut as a task's is (task-prompts.ts), so a long one can't crowd out the rest. */
function projectNote(project: ProjectInfo): string {
  const brief = project.brief.trim().slice(0, BRIEF_LENGTH);
  return render(c('project'), {
    key: project.key,
    title: project.title,
    status: project.status,
    brief: brief ? `\n### Project brief\n${brief}\n` : '',
  }).trimEnd();
}

/** One quick call names a conversation started without a title, from its first message. */
export function conversationTitlePrompt(message: string): string {
  return render(c('title'), { message: message.slice(0, TITLE_INPUT) });
}

/** Where a tag reads from: every tagged resource is at /api/<resource>s/<id>, but a person is under /api/people. */
function tagLine(tag: TagInfo): string {
  const id = String(tag.resourceId);
  if (tag.resource === 'person') {
    // Who someone is says little on its own: what they agreed to do, and where, says more.
    return `- person /api/people/${id}, with their /action-items and /meetings under it`;
  }
  const path = `/api/${tag.resource}s/${id}`;
  if (tag.resource !== 'document') return `- ${tag.resource} ${path}`;
  const place =
    (tag.section ?? tag.quote)
      ? ` (the part${tag.section ? ` under "${tag.section}"` : ''}${tag.quote ? `: "${tag.quote}"` : ''})`
      : '';
  return `- document ${path}/content${place}`;
}

/** The user's message, after a handoff from a fresh start and what was said since this agent last answered. */
export function conversationReply(input: {
  message: string;
  handoff: string;
  earlier: SaidInfo[];
}): string {
  const { message, handoff, earlier } = input;
  if (!handoff && earlier.length === 0) return message;
  const said = earlier.slice(-EARLIER_CAP).map(saidLine).join('\n\n');
  return render(c('reply'), {
    handoff: handoff ? `## Handoff from the previous session\n\n${handoff}\n\n` : '',
    earlier: said ? `${render(c('earlier'), { messages: said })}\n\n` : '',
    message,
  });
}

function saidLine(said: SaidInfo): string {
  const who = said.handle === null ? 'Me' : `@${said.handle}`;
  const what = said.kind === 'note' ? ' (a note)' : '';
  const body = said.body.trim();
  const cut = body.length > EARLIER_LENGTH ? `${body.slice(0, EARLIER_LENGTH)}…` : body;
  return `**${who}${what}:** ${cut}`;
}

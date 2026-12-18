// Every prompt, as it is sent. Prompts are code: a snapshot that changes is a change in what Claude does, so
// review it like one. Update with `npx vitest run -u apps/server/test/run-prompts.test.ts`.
import { readdirSync } from 'node:fs';
import path from 'node:path';
import { expect, test } from 'vitest';
import { render, template, variablesOf } from '../src/runner/prompts.ts';
import * as talk from '../src/runner/conversation-prompts.ts';
import * as prompts from '../src/runner/task-prompts.ts';

const api = 'http://127.0.0.1:4320';
const todo: prompts.TaskInfo = {
  id: 12,
  title: 'Book the offsite venue',
  description: 'Twelve people, two nights in March, near a train station.',
  isTodo: true,
};
const scheduled: prompts.TaskInfo = {
  ...todo,
  id: 40,
  title: 'Weekly status digest',
  isTodo: false,
};

test.each([
  ['plan, first time', () => prompts.planPrompt(todo, api, false)],
  ['plan, again', () => prompts.planPrompt(todo, api, true)],
  ['start a scheduled task', () => prompts.startTaskPrompt(scheduled)],
  ['lessons, new session', () => prompts.lessonsPrompt(todo, false, 'The second venue cancelled.')],
  ['lessons, same session', () => prompts.lessonsPrompt(todo, true, '')],
  [
    'a sub-TODO done, with a plan',
    () => prompts.parentDonePrompt({ id: 13, title: 'Book rooms' }, 'Got the lake house.', true),
  ],
  [
    'a sub-TODO done, no plan',
    () => prompts.parentDonePrompt({ id: 13, title: 'Book rooms' }, '', false),
  ],
  ['handoff', () => prompts.handoffPrompt()],
  ['plan check', () => prompts.planCheckPrompt()],
  ['plan check, sub-TODO done', () => prompts.planCheckPrompt('Sub-TODO #14 is done.')],
  [
    'approved call',
    () =>
      prompts.approvedCallPrompt({
        id: 1,
        tool: 'mcp__slack__send_message',
        input: { channel: '#team-offsite', text: 'Here are the three venues we liked.' },
      }),
  ],
  ['one answer', () => prompts.answersPrompt([{ question: 'Budget per night?', answer: '€150' }])],
  [
    'two answers',
    () =>
      prompts.answersPrompt([
        { question: 'Budget per night?', answer: '€150' },
        { question: 'Which city?', answer: 'Lisbon' },
      ]),
  ],
  [
    'step done',
    () => prompts.stepPrompt('continue', 'Ask the team for dates', 'Everyone said yes.'),
  ],
  ['step run', () => prompts.stepPrompt('run', 'Compare the three venues', '')],
  ['step ready', () => prompts.stepPrompt('ready', 'Book the venue', '')],
  ['step question', () => prompts.stepPrompt('ask', 'Book the venue', 'Can we pay by card?')],
  [
    'reply in a thread',
    () =>
      prompts.replyInThreadPrompt({
        thread: 'the thread "Venues"',
        where: " It's about `venues.md`: if I ask for a change, edit that directly.",
        unsentNotes: ['- Casa Azul has no lift.'],
        message: 'Drop Casa Azul.',
      }),
  ],
  ['new session', () => prompts.newSessionPrompt(todo, 'We picked Lisbon.', 'Any news?')],
  ['new session, no handoff', () => prompts.newSessionPrompt(todo, '', 'Any news?')],
  ['title', () => prompts.titlePrompt('need to sort out where the team stays in march')],
  ['system: TODO', () => prompts.systemHead(todo, api)],
  ['system: task', () => prompts.systemHead(scheduled, api)],
  ['thread note', () => prompts.threadNote()],
  ['documents', () => prompts.documentsNote('/data/tasks/12')],
  ['follow-ups', () => prompts.followUpNote({ ...todo, parentId: null }, api)],
  ['follow-up of a follow-up', () => prompts.followUpNote({ ...todo, parentId: 9 }, api)],
  [
    'related',
    () =>
      prompts.relatedNote(
        ['- #13 [open] Plan the offsite agenda (folder: /data/tasks/13)'],
        ['- Offsite planning sync (documents: /data/meetings/5)'],
        todo,
        api,
      ),
  ],
  ['related, none', () => prompts.relatedNote([], [], todo, api)],
  [
    'project',
    () =>
      prompts.projectNote({
        key: 'OFF',
        title: 'Team offsite',
        status: 'active',
        brief: 'Two days in March for the platform team.',
        tasksFolder: '/data/tasks',
        context: {
          folder: '/notes/offsite',
          isFound: true,
          files: ['budget.md'],
          isTruncated: true,
        },
        others: ['- #13 [open] Plan the offsite agenda'],
      }),
  ],
  [
    'project, context folder gone',
    () =>
      prompts.projectNote({
        key: 'OFF',
        title: 'Team offsite',
        status: 'paused',
        brief: '',
        tasksFolder: '/data/tasks',
        context: { folder: '/notes/offsite', isFound: false, files: [], isTruncated: false },
        others: [],
      }),
  ],
  [
    'memory',
    () =>
      prompts.memoryNote(
        {
          aboutMe: 'I run the platform team.',
          memories: ['- [#3 person] **Dana Reyes (venue contact)**: prefers email.'],
          notShown: 4,
          isAutoSaveOn: true,
          projectId: 2,
        },
        todo,
        api,
      ),
  ],
  [
    'memory, saving off',
    () =>
      prompts.memoryNote(
        { aboutMe: '', memories: [], notShown: 0, isAutoSaveOn: false, projectId: null },
        todo,
        api,
      ),
  ],
  [
    'conversation, with others, instructions and tags',
    () =>
      talk.conversationSystem({
        agent: { handle: 'scout', name: 'Scout', instructions: 'Give your sources.' },
        others: [{ handle: 'editor', name: 'Editor', instructions: '' }],
        tags: [
          { resource: 'task', resourceId: 12, section: null, quote: null },
          { resource: 'document', resourceId: 3, section: 'Budget', quote: 'under 4k' },
          { resource: 'person', resourceId: 1, section: null, quote: null },
        ],
        project: null,
        conversationId: 5,
        folder: '/data/conversations/5',
        api,
      }),
  ],
  [
    'conversation, alone',
    () =>
      talk.conversationSystem({
        agent: { handle: 'claude', name: 'Claude', instructions: '' },
        others: [],
        tags: [],
        project: null,
        conversationId: 5,
        folder: '/data/conversations/5',
        api,
      }),
  ],
  [
    'conversation in a project, with its brief',
    () =>
      talk.conversationSystem({
        agent: { handle: 'claude', name: 'Claude', instructions: '' },
        others: [],
        tags: [],
        project: {
          key: 'OFF',
          title: 'Team offsite',
          status: 'active',
          brief: 'Two days in March for about 20 people. Sam decides.',
        },
        conversationId: 5,
        folder: '/data/conversations/5',
        api,
      }),
  ],
  [
    'conversation in a project with no brief',
    () =>
      talk.conversationSystem({
        agent: { handle: 'claude', name: 'Claude', instructions: '' },
        others: [],
        tags: [],
        project: { key: 'OFF', title: 'Team offsite', status: 'active', brief: '  ' },
        conversationId: 5,
        folder: '/data/conversations/5',
        api,
      }),
  ],
  ['conversation title', () => talk.conversationTitlePrompt('Where should we hold the offsite?')],
  ['agent instructions, on a task too', () => talk.agentNote('  Give your sources.  ') ?? ''],
  [
    'conversation reply, after a handoff and what others said',
    () =>
      talk.conversationReply({
        message: 'Book it.',
        handoff: 'We picked Birch Bay.',
        earlier: [
          { handle: null, kind: 'message', body: '@editor draft the invite.' },
          { handle: 'editor', kind: 'message', body: 'Draft: join us.' },
          { handle: null, kind: 'note', body: 'Budget is tight.' },
        ],
      }),
  ],
])('%s', (_name, build) => {
  expect(build()).toMatchSnapshot();
});

test('never puts a run’s token in a prompt, only the variable the run has it in', () => {
  for (const area of ['task', 'meeting', 'conversation', 'policy']) {
    const folder = path.resolve(import.meta.dirname, '../prompts', area);
    for (const file of readdirSync(folder)) {
      const text = template(`${area}/${file.replace(/\.md$/, '')}`);
      if (text.includes('Authorization')) expect(text, file).toMatch(/Bearer \$DUET_RUN_TOKEN/);
      expect(text, file).not.toMatch(/x-duet-token/i);
    }
  }
});

test('refuses a variable that is missing or not used, and puts values in as they are', () => {
  expect(variablesOf('task/step-ask')).toEqual(['step', 'question']);
  expect(() => render('task/step-ask', { step: 'Book it' })).toThrow(/missing question/);
  expect(() => render('task/step-ask', { step: 'a', question: 'b', extra: 'c' })).toThrow(
    /not used: extra/,
  );
  expect(render('task/step-ask', { step: '{{question}}', question: '$&' })).toBe(
    'About this step of the action plan: "{{question}}"\n\n$&',
  );
  expect(() => template('../secrets')).toThrow(/No prompt/);
});

// Every meeting prompt, as it is sent. A changed snapshot is a change in what Claude does: review it like one.
import { expect, test } from 'vitest';
import * as prompts from '../src/runner/meeting-prompts.ts';
import { render } from '../src/runner/prompts.ts';

const api = 'http://127.0.0.1:4320';
const planning: prompts.MeetingInfo = {
  id: 5,
  title: 'Offsite planning sync',
  when: 'Thu 11 Dec, 10:00–10:30',
  minutes: 30,
  organizer: 'Dana Reyes',
  location: 'Room 4',
  joinUrl: 'https://example.com/join/5',
  me: 'Sam Lee sam@example.com',
  recording: 'zoom id 8812 (meeting 4401), has a transcript',
  attendees: [
    '- Dana Reyes <dana@example.com> — accepted',
    '- Sam Lee <sam@example.com> (me) — accepted',
  ],
  description: 'Pick dates and a venue.',
  history: [
    '### Thu 4 Dec, 10:00–10:30\nWe shortlisted Lisbon and Porto.\nTODOs I took from it:\n  - #12 [open] Book the offsite venue',
  ],
};
const bare: prompts.MeetingInfo = {
  ...planning,
  organizer: null,
  location: null,
  joinUrl: null,
  me: null,
  recording: null,
  attendees: [],
  description: '',
  history: [],
};
const skill = {
  cleanSkill: '/skills/clean-transcript/SKILL.md',
  vttToMd: '/skills/clean-transcript/scripts/vtt-to-md.mjs',
};

test.each([
  ['brief, everything', () => prompts.meetingBrief(planning)],
  ['brief, bare', () => prompts.meetingBrief(bare)],
  ['prep', () => prompts.prepPrompt(planning, api)],
  [
    'summary, transcript to find',
    () =>
      prompts.summaryPrompt(planning, api, {
        transcript: 'find',
        todos: ['- #12 [open] Book the offsite venue'],
        ...skill,
      }),
  ],
  [
    'summary, pasted, no TODOs',
    () => prompts.summaryPrompt(bare, api, { transcript: 'pasted', todos: [], ...skill }),
  ],
  [
    'summary, pulled before',
    () => prompts.summaryPrompt(bare, api, { transcript: 'saved', todos: [], ...skill }),
  ],
  ['question', () => prompts.askPrompt(planning, 'Who owns the budget?', api)],
  [
    'new agenda',
    () =>
      prompts.agendaPrompt(planning, api, {
        instructions: 'Keep it to 25 minutes',
        hasAgenda: false,
        hasPrep: true,
      }),
  ],
  [
    'new agenda, replacing',
    () => prompts.agendaPrompt(bare, api, { instructions: null, hasAgenda: true, hasPrep: false }),
  ],
  [
    'revised agenda',
    () =>
      prompts.agendaPrompt(bare, api, {
        instructions: 'Move venues first',
        hasAgenda: true,
        hasPrep: false,
      }),
  ],
  ['system', () => prompts.meetingSystemPrompt(bare)],
  [
    'calendar sync, past and future',
    () =>
      prompts.syncPrompt({
        from: '2026-12-08T00:00:00.000Z',
        to: '2026-12-20T00:00:00.000Z',
        now: new Date('2026-12-12T09:00:00.000Z'),
        timeZone: 'Europe/Lisbon',
        projects: ['OFF: Team offsite — Two days in March'],
      }),
  ],
  [
    'calendar sync, future only, no projects',
    () =>
      prompts.syncPrompt({
        from: '2026-12-13T00:00:00.000Z',
        to: '2026-12-20T00:00:00.000Z',
        now: new Date('2026-12-12T09:00:00.000Z'),
        timeZone: 'Europe/Lisbon',
        projects: [],
      }),
  ],
])('%s', (_name, build) => {
  expect(build()).toMatchSnapshot();
});

test.each([
  [
    'project, with its brief',
    () =>
      render('meeting/project', {
        key: 'OFF',
        title: 'Team offsite',
        status: 'active',
        brief: '\n### Project brief\nTwo days in March.\n',
      }),
  ],
  ['documents folder', () => render('meeting/documents', { folder: '/data/meetings/5' })],
])('%s', (_name, build) => {
  expect(build()).toMatchSnapshot();
});

// The saved prompts a new copy of duet-lite starts with: the old app's three starter "actions".
//
// These are prompts, so their wording is behavior: change it as carefully as code. The text is the old app's,
// with its words for things brought up to date (a TODO is a task, an artifact a document).
import type { Database } from '../../db/database.ts';

const STARTERS = [
  {
    title: 'After a meeting',
    icon: '📝',
    place: 'new-task',
    question:
      'Which meeting, and anything you want to add? (Leave blank for the one that just ended.)',
    instructions: `Wrap up the meeting I just had (or the one named in the details).

1. Find it on my calendar: title, time, attendees.
2. Gather what was said: meeting notes or transcripts (Notion, Google Docs, Zoom/Meet recordings), and
   related Slack threads or emails from around the meeting.
3. Save \`meeting-notes.md\`: summary, decisions, open questions, and action items with owner and due date.
4. Add a task for each action item that is mine.
5. Draft a follow-up to the attendees (email or Slack, whichever the team uses) as a draft. Don't send it.`,
  },
  {
    title: 'Draft a reply',
    icon: '✉️',
    place: 'task',
    question: 'Anything the reply must say?',
    instructions: `Draft the next message I should send for this task (email, Slack or Jira comment, whichever fits), based on
everything in this thread. Save it as a draft or a document, show it in your reply, and don't send it.`,
  },
  {
    title: 'Dig deeper',
    icon: '🔎',
    place: 'task',
    question: null,
    instructions: `Research this task more deeply. Check every source you can reach for anything we haven't looked at yet,
update the documents with what you find, and tell me what changed and whether the plan should change.`,
  },
];

/**
 * Adds the starters to a database that's never been used: no settings yet, and no prompts. The settings row is
 * made with them, in one transaction, so they're added exactly once. A starter the user deletes stays deleted,
 * and a crash before they're saved leaves nothing, so the next start adds them. `npm run db:seed` makes
 * settings too, so a seeded database keeps the spec's examples. The importer from the old app (#13) brings the
 * user's own actions, starters included: it must replace these, not add to them.
 */
export async function addStarterPromptsOnce(db: Database): Promise<boolean> {
  return db.$transaction(async (tx) => {
    const used = (await tx.settings.count()) > 0 || (await tx.prompt.count()) > 0;
    if (used) return false;
    await tx.settings.create({ data: { id: 1 } });
    await tx.prompt.createMany({ data: STARTERS });
    return true;
  });
}

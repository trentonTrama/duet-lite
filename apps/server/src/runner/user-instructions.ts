// What the user adds to Claude's instructions in Settings, one text for each place Claude works. Added after the
// built-in prompts and framed as refining them, so it can add to them but never take anything away; withPolicy
// (safety.ts) still puts the drafts-only rules after it, on every call.
import { readdirSync } from 'node:fs';
import path from 'node:path';
import type { BuiltInPrompt } from '@duet-lite/contract/types';
import type { Database } from '../db/database.ts';
import { render, template } from './prompts.ts';

export type Place = 'task' | 'conversation' | 'meeting';

const FIELD = {
  task: 'taskInstructions',
  conversation: 'conversationInstructions',
  meeting: 'meetingInstructions',
} as const;

/** The user's instructions for runs in this place, framed, or null if they have none. */
export async function userInstructions(db: Database, place: Place): Promise<string | null> {
  const settings = await db.settings.findUnique({
    where: { id: 1 },
    select: { taskInstructions: true, conversationInstructions: true, meetingInstructions: true },
  });
  const text = (settings?.[FIELD[place]] ?? '').trim();
  return text ? render('user/instructions', { instructions: text }) : null;
}

const FOLDER = path.resolve(import.meta.dirname, '../../prompts');
const AREAS = ['conversation', 'meeting', 'policy', 'task', 'user'] as const;

/** Every built-in prompt, as written, for the user to read. The files are the prompts: nothing else to keep. */
export function builtInPrompts(): BuiltInPrompt[] {
  return AREAS.flatMap((area) =>
    readdirSync(path.join(FOLDER, area))
      .filter((file) => file.endsWith('.md'))
      .sort()
      .map((file) => {
        const name = `${area}/${file.slice(0, -'.md'.length)}`;
        return { name, area, text: template(name) };
      }),
  );
}

// The user's settings: one row, made with its defaults the first time it's read or changed.
import type { Settings, SettingsUpdate } from '@duet-lite/contract/types';
import type { Database } from '../../db/database.ts';
import { changed, type Events } from '../../http/events.ts';

const ROW = { id: 1 } as const;
const FIELDS = {
  aboutMe: true,
  isMemoryAutoSaveOn: true,
  calendarSyncMinutes: true,
  taskInstructions: true,
  conversationInstructions: true,
  meetingInstructions: true,
} as const;

export function readSettings(db: Database): Promise<Settings> {
  return db.settings.upsert({ where: ROW, create: {}, update: {}, select: FIELDS });
}

export function changeSettings(
  db: Database,
  events: Events,
  change: SettingsUpdate,
): Promise<Settings> {
  // Only the fields the spec allows: the validator already refused anything else, and this keeps `id` out.
  const {
    aboutMe,
    isMemoryAutoSaveOn,
    calendarSyncMinutes,
    taskInstructions,
    conversationInstructions,
    meetingInstructions,
  } = change;
  const data = {
    aboutMe,
    isMemoryAutoSaveOn,
    calendarSyncMinutes,
    taskInstructions,
    conversationInstructions,
    meetingInstructions,
  };
  return events.afterSave(
    () => db.settings.upsert({ where: ROW, create: data, update: data, select: FIELDS }),
    // Settings are one row with no id of their own.
    () => [changed({ change: 'updated', resource: 'settings', id: null })],
  );
}

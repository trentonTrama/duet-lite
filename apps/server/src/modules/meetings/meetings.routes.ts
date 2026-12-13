import type { Database } from '../../db/database.ts';
import type { Events } from '../../http/events.ts';
import type { Handlers } from '../../http/handlers.ts';
import type { CalendarReader } from './calendar.ts';
import { CalendarSyncs } from './calendar-syncs.service.ts';
import * as meetings from './meetings.service.ts';

export function meetingsRoutes(
  db: Database,
  events: Events,
  calendar: CalendarReader,
  /** Before a meeting is deleted: its runs stop, so none goes on working on something that's gone. */
  deleting: (meetingId: number) => Promise<void> = () => Promise.resolve(),
) {
  const syncs = new CalendarSyncs(db, events, calendar);
  return {
    listMeetings: async (request, reply) => {
      reply.code(200).send(await meetings.listMeetings(db, request.query));
    },
    createMeeting: async (request, reply) => {
      reply.code(201).send(await meetings.createMeeting(db, events, request.body));
    },
    listMeetingSeriesMeetings: async (request, reply) => {
      reply.code(200).send(await meetings.listSeriesMeetings(db, request.params.meetingSeriesId));
    },
    listProjectMeetings: async (request, reply) => {
      reply.code(200).send(await meetings.listProjectMeetings(db, request.params.projectId));
    },
    getMeeting: async (request, reply) => {
      reply.code(200).send(await meetings.getMeeting(db, request.params.meetingId));
    },
    updateMeeting: async (request, reply) => {
      const { meetingId } = request.params;
      reply.code(200).send(await meetings.updateMeeting(db, events, meetingId, request.body));
    },
    deleteMeeting: async (request, reply) => {
      await meetings.deleteMeeting(db, events, request.params.meetingId, deleting);
      reply.code(204).send();
    },
    listMeetingSeries: async (_request, reply) => {
      reply.code(200).send(await meetings.listMeetingSeries(db));
    },
    getMeetingSeries: async (request, reply) => {
      reply.code(200).send(await meetings.getMeetingSeries(db, request.params.meetingSeriesId));
    },
    updateMeetingSeries: async (request, reply) => {
      const { meetingSeriesId } = request.params;
      reply
        .code(200)
        .send(await meetings.updateMeetingSeries(db, events, meetingSeriesId, request.body));
    },
    listCalendarSyncs: async (_request, reply) => {
      reply.code(200).send(await syncs.list());
    },
    createCalendarSync: async (request, reply) => {
      reply.code(201).send(await syncs.start(request.body));
    },
    getCalendarSync: async (request, reply) => {
      reply.code(200).send(await syncs.get(request.params.calendarSyncId));
    },
    updateCalendarSync: async (request, reply) => {
      reply.code(200).send(await syncs.stop(request.params.calendarSyncId));
    },
  } satisfies Handlers;
}

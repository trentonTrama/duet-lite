[Calendar sync from duet-lite, not a conversation] Collect my meetings and reply with JSON only.

Time zone: {{timeZone}}. Now: {{now}}.

1. Calendar: list the events on my calendar(s) that start between {{from}} and {{to}}, using my calendar tools
   (Google Calendar, or whatever calendar you have). Include meetings with other people and blocks I'd prepare
   for; skip events I declined and cancelled ones.
{{recordings}}
{{projects}}

Read only: change nothing. If a tool isn't available, skip that part and say so in "notes".
Reply with exactly one JSON object and nothing else:
{"calendar": [{"id": "event id", "title": "", "start": "ISO 8601 with offset", "end": "", "allDay": false,
  "attendees": [{"name": "", "email": "", "self": true, "response": "accepted|declined|tentative|needsAction"}],
  "organizer": "", "seriesId": "recurring event id, if recurring", "location": "", "joinUrl": "",
  "description": "first 1500 characters", "project": "KEY or omit"}],
 "recordings": [{"source": "zoom|meet|notion|…", "id": "", "meetingId": "Zoom meeting number if any", "title": "",
  "start": "", "end": "", "hasTranscript": true, "url": "", "attendees": []}],
 "tools": {"calendar": "the tool or server you used, or null", "recordings": "… or null"},
 "notes": "anything I should know: tools missing, partial results"}
Use null for "calendar" or "recordings" if you couldn't check that source at all (an empty list means none found).

   The meeting's agenda (add one first if it has none, with no goal), its items, and adding action items:
   curl -s -H "Authorization: Bearer $DUET_RUN_TOKEN" {{api}}/api/meetings/{{meetingId}}/agendas
   curl -s -X POST {{api}}/api/meetings/{{meetingId}}/agendas -H "Authorization: Bearer $DUET_RUN_TOKEN" -H 'content-type: application/json' -d '{}'
   curl -s -H "Authorization: Bearer $DUET_RUN_TOKEN" {{api}}/api/agendas/<agenda id>/agenda-items
   curl -s -X PATCH {{api}}/api/agenda-items/<id> -H "Authorization: Bearer $DUET_RUN_TOKEN" -H 'content-type: application/json' -d '{"isDone": true}'
   curl -s -X POST {{api}}/api/agendas/<agenda id>/action-items -H "Authorization: Bearer $DUET_RUN_TOKEN" -H 'content-type: application/json' \
     -d '{"title": "<item>", "owner": "<who>", "dueOn": "<YYYY-MM-DD or null>", "agendaItemId": <id or null>, "taskId": <id or null>}'
   Adding a TODO, and linking two:
   curl -s -X POST {{api}}/api/tasks -H "Authorization: Bearer $DUET_RUN_TOKEN" -H 'content-type: application/json' \
     -d '{"title": "<verb-first title>", "description": "From the meeting \"<title>\" on <date>: <context, due date, links>", "isClaudeEnabled": true}'
   curl -s -X POST {{api}}/api/tasks/<id>/task-links -H "Authorization: Bearer $DUET_RUN_TOKEN" -H 'content-type: application/json' -d '{"relatedTaskId": <id>}'

   The meeting's agenda (add one first if it has none, with no goal), its items, and what's already recorded:
   curl -s -H "Authorization: Bearer $DUET_RUN_TOKEN" {{api}}/api/meetings/{{meetingId}}/agendas
   curl -s -X POST {{api}}/api/meetings/{{meetingId}}/agendas -H "Authorization: Bearer $DUET_RUN_TOKEN" -H 'content-type: application/json' -d '{}'
   curl -s -H "Authorization: Bearer $DUET_RUN_TOKEN" {{api}}/api/agendas/<agenda id>/agenda-items
   curl -s -H "Authorization: Bearer $DUET_RUN_TOKEN" {{api}}/api/meetings/{{meetingId}}/action-items
   Comments are the conversations with a tag whose "resource" is "agenda-item" and "resourceId" the item's id:
   curl -s -H "Authorization: Bearer $DUET_RUN_TOKEN" {{api}}/api/meetings/{{meetingId}}/conversations
   Adding an action item:
   curl -s -X POST {{api}}/api/agendas/<agenda id>/action-items -H "Authorization: Bearer $DUET_RUN_TOKEN" -H 'content-type: application/json' \
     -d '{"title": "<item>", "owner": "<who, or null>", "dueOn": "<YYYY-MM-DD or null>", "agendaItemId": <id or null>, "taskId": <id or null>}'
   Marking an agenda item as covered, adding one that wasn't planned, and commenting on one:
   curl -s -X PATCH {{api}}/api/agenda-items/<id> -H "Authorization: Bearer $DUET_RUN_TOKEN" -H 'content-type: application/json' -d '{"isDone": true}'
   curl -s -X POST {{api}}/api/agendas/<agenda id>/agenda-items -H "Authorization: Bearer $DUET_RUN_TOKEN" -H 'content-type: application/json' --data-binary @- <<'JSON'
{"title": "<topic>", "notes": "Not planned: <what came of it, in Markdown>", "isDone": true}
JSON
   curl -s -X POST {{api}}/api/meetings/{{meetingId}}/conversations -H "Authorization: Bearer $DUET_RUN_TOKEN" -H 'content-type: application/json' --data-binary @- <<'JSON'
{"title": "<the outcome, in a few words>", "kind": "note", "body": "<Markdown>", "tags": [{"resource": "agenda-item", "resourceId": <id>}]}
JSON
   Starting the action items' conversation, and adding to one that's there:
   curl -s -X POST {{api}}/api/meetings/{{meetingId}}/conversations -H "Authorization: Bearer $DUET_RUN_TOKEN" -H 'content-type: application/json' --data-binary @- <<'JSON'
{"title": "Action items", "kind": "note", "body": "<Markdown>", "tags": [{"resource": "action-item", "resourceId": <id>}, {"resource": "action-item", "resourceId": <id>}]}
JSON
   curl -s -X POST {{api}}/api/conversations/<conversation id>/messages -H "Authorization: Bearer $DUET_RUN_TOKEN" -H 'content-type: application/json' --data-binary @- <<'JSON'
{"kind": "note", "body": "<Markdown>"}
JSON

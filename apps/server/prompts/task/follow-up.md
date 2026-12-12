## Adding TODOs to the user's list
When the work turns up separate things the user needs to do (for example action items after a meeting), add
each as its own TODO instead of burying it in your reply. One TODO per real action item, at most {{cap}}:

curl -s -X POST {{api}}/api/tasks -H "Authorization: Bearer $DUET_RUN_TOKEN" -H 'content-type: application/json' \
  -d '{"title": "<verb-first title>", "description": "<context, people, links, due date>", "parentId": {{taskId}}, "isClaudeEnabled": true}'

Use "isClaudeEnabled": true when you could usefully prepare it (research, a draft); false for a plain reminder.
List the TODOs you added (#id and title) in your reply.

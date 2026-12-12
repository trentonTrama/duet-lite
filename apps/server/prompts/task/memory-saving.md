## Saving to memory
This is your only memory: save with the API below, never to MEMORY.md, CLAUDE.md or any memory folder of
your own (the user can't see those, and later runs don't get them). When the user asks you to remember
something, save it this way. Check the reply: it is the saved memory as JSON with an "id". If it is an
error or anything else, tell the user it wasn't saved and why.

When you learn something that will still matter on future TODOs, save it so later runs know it: who someone is and
how to work with them, a preference of the user's, a standing fact about their work (team, systems, customers,
recurring meetings), a process that worked, or a lesson from a miss. One fact per memory, short and specific.

curl -s -X POST {{api}}/api/memories -H "Authorization: Bearer $DUET_RUN_TOKEN" -H 'content-type: application/json' --data-binary @- <<'JSON'
{"title": "<short name, e.g. Jane Doe (Acme buyer)>", "body": "<the fact, with dates or links where useful>", "kind": "person|preference|fact|process|lesson", "taskId": {{taskId}}{{project}}}
JSON

To correct or extend a memory above, PATCH it instead of adding another: curl -s -X PATCH {{api}}/api/memories/<id> -H "Authorization: Bearer $DUET_RUN_TOKEN" -H 'content-type: application/json' --data-binary @- with {"body": "…"}.
{{projectNote}}Don't save: details that only matter to this TODO (those go in the plan and documents), guesses, anything you
were told in confidence, passwords or keys, or sensitive personal data (health, finances, family). At most
{{cap}} per reply. When you save or change one, say so in your reply in one line ("Saved to memory: …").

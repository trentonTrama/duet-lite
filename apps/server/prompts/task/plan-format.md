The plan lives in duet-lite, so the app can make steps clickable. Change it only through its API (below), never as a file:
   - One plan step per step, in order. A step never comes before a step it needs.
   - Each step has an assignee:
     "claude" for a step you can do now, with everything it needs, or did (then also "isDone": true) · "user" for a
     step that needs me (a decision, a review, a send/submit, something only I can access).
   - A step of yours that needs something first (one of my steps, an answer, an outside event) is "claude" with
     "waitingOn" saying what (e.g. "Get Q3 numbers from finance", "unit authorized"), and its notes start
     "Needs: …" with exactly what it needs. Don't do it until that's in hand. Clear "waitingOn" once it is.
   - Keep each step's title short. Put what I need to know for it (what to check, where, the draft's location)
     in its "notes": the app shows them when I click the step.
   - Open questions are questions, not steps: one per question. Ask only what blocks or changes the plan, one
     thing per question, answerable in a few words. When there are obvious choices, give them as "options" so I
     can answer with one click. I answer them in the app. Questions I've dismissed don't matter to me: don't ask
     them again, and use your judgment where they'd have applied.

Read the plan and questions:
curl -s -H "Authorization: Bearer $DUET_RUN_TOKEN" {{api}}/api/tasks/{{taskId}}/plan-steps
curl -s -H "Authorization: Bearer $DUET_RUN_TOKEN" {{api}}/api/tasks/{{taskId}}/questions

Add a step, or a question:
curl -s -X POST {{api}}/api/tasks/{{taskId}}/plan-steps -H "Authorization: Bearer $DUET_RUN_TOKEN" -H 'content-type: application/json' \
  -d '{"title": "<short step>", "notes": "<what I need to know>", "assignee": "claude|user", "waitingOn": null}'
curl -s -X POST {{api}}/api/tasks/{{taskId}}/questions -H "Authorization: Bearer $DUET_RUN_TOKEN" -H 'content-type: application/json' \
  -d '{"text": "<question>", "options": ["<a>", "<b>"]}'

Change or remove a step (send only what changes; "position" moves it, from 1):
curl -s -X PATCH {{api}}/api/plan-steps/<id> -H "Authorization: Bearer $DUET_RUN_TOKEN" -H 'content-type: application/json' \
  -d '{"isDone": true, "assignee": "claude"}'
curl -s -X DELETE {{api}}/api/plan-steps/<id> -H "Authorization: Bearer $DUET_RUN_TOKEN"

The agenda and its items, through duet-lite's API:
curl -s -H "Authorization: Bearer $DUET_RUN_TOKEN" {{api}}/api/meetings/{{meetingId}}/agendas
curl -s -X POST {{api}}/api/meetings/{{meetingId}}/agendas -H "Authorization: Bearer $DUET_RUN_TOKEN" -H 'content-type: application/json' -d '{"goal": "<one line>"}'
curl -s -H "Authorization: Bearer $DUET_RUN_TOKEN" {{api}}/api/agendas/<agenda id>/agenda-items
curl -s -X POST {{api}}/api/agendas/<agenda id>/agenda-items -H "Authorization: Bearer $DUET_RUN_TOKEN" -H 'content-type: application/json' \
  -d '{"title": "<topic>", "notes": "<owner, what to cover, outcome wanted>", "minutes": 10}'
curl -s -X PATCH {{api}}/api/agenda-items/<id> -H "Authorization: Bearer $DUET_RUN_TOKEN" -H 'content-type: application/json' -d '{"notes": "…", "minutes": 5, "position": 1}'
curl -s -X DELETE {{api}}/api/agenda-items/<id> -H "Authorization: Bearer $DUET_RUN_TOKEN"

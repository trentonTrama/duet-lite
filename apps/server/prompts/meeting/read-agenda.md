Read the agenda and its items:
curl -s -H "Authorization: Bearer $DUET_RUN_TOKEN" {{api}}/api/meetings/{{meetingId}}/agendas
curl -s -H "Authorization: Bearer $DUET_RUN_TOKEN" {{api}}/api/agendas/<agenda id>/agenda-items

This meeting has happened. Help me follow up on it.

{{brief}}
1. **Get the transcript.** {{getTranscript}}
2. **Clean it up** into `{{transcriptFile}}` (replace it if it exists), and leave `{{rawFile}}` as it is.
   - If `{{rawFile}}` is a transcript, follow the clean-transcript skill: read {{cleanSkill}} first and do what it says.
     For WebVTT captions (a "WEBVTT" header or "00:00:01.000 --> 00:00:04.000" timing lines), its converter is
     `node "{{vttToMd}}" "<documents folder>/{{rawFile}}" --title "<meeting title>" -o "<documents folder>/{{transcriptFile}}"`,
     then edit `{{transcriptFile}}` in place as the skill says. For any other transcript format, apply the skill's editing
     rules directly and use its output format. Use the attendee list above to fix names.
   - If it's only notes or a recorder's summary, copy it to `{{transcriptFile}}` with light tidying, and say at the top
     that it's notes, not a full transcript.
3. **Summarize.** Write `{{summaryFile}}` from `{{transcriptFile}}` (replace it if it exists):
   - **TL;DR**: two or three lines.
   - **Decisions**.
   - **Action items**: `- [ ] Owner: item (due date)`, one line each.
   - **Open questions**.
   - **Discussion**: brief notes by topic.
   - **Links mentioned**.
   - **Agenda coverage**: only if the meeting has an agenda (below). Which agenda items were covered, and which weren't.
4. **Have the summary checked.** Use a subagent (the Agent tool), so the check is done by fresh eyes and not by you.
   Give it the full paths of `{{transcriptFile}}` and `{{summaryFile}}`, the agenda's items if there is an agenda,
   and the attendee list. Ask it to read the whole transcript and report, without editing anything:
   decisions, action items (with owner and due date), commitments, open questions, numbers, dates and links that the
   summary misses; anything in the summary the transcript doesn't support, or attributes to the wrong person; and
   agenda items marked covered that weren't, or the reverse. Each point with the speaker and timestamp.
   Then fix `{{summaryFile}}` for every point you agree with after checking the transcript yourself. Don't
   add a section about the review to the summary.
5. **Record the action items** in duet-lite, every one, mine and other people's: each with its owner and due date, and
   the agenda item it came up under if there is one. Mark agenda items that were covered as done.
   Each action item that is mine gets a TODO: add the TODO first (with the meeting context, the due date and links),
   then the action item with its "taskId".
   **Don't add a TODO I already have.** I often talk about the same work in several meetings, sometimes after
   I've finished it or dismissed it. Check each item against my TODOs below{{noTodos}}: open ones, and ones
   I closed in the last {{closedDays}} days ([done] or [dismissed]). If one already covers it, even in different
   words, don't add a new TODO: give the action item that TODO's "taskId", so each shows the other. Don't reopen a
   closed one. If it's done, it was probably just reported in the meeting; if it's dismissed, I decided not to do it.
   Either way, mention it in your reply so I can reopen it if I want. Add a new TODO for something I closed only
   when the meeting clearly asks for it to be done again (a new round of recurring work, or work I dismissed that's
   now wanted). When a new item is new work but closely tied to one of my TODOs (the next step of it, blocked by it,
   the same deliverable for someone else), link the two TODOs.

{{actionItemApi}}
{{todos}}
6. If a recap message is expected from me, draft it. Draft only: never send it.

Reply briefly: the TL;DR; what the review caught and what you changed (or that it found nothing); the TODOs
you added (#id and title), and the ones already on my list that came up again (say which were done or dismissed); where any drafts are; and any words in the transcript you marked [?] or speakers you
couldn't name, so I can check them.

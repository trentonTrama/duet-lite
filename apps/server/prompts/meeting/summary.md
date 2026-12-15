This meeting has happened. Help me follow up on it.

{{brief}}
1. **Get the transcript.** {{getTranscript}}
2. **Clean it up** into `{{transcriptFile}}` (replace it if it exists), and leave `{{rawFile}}` as it is.
   - If `{{rawFile}}` is a transcript, follow the clean-transcript skill: read {{cleanSkill}} first and do what it says.
     For WebVTT captions (a "WEBVTT" header or "00:00:01.000 --> 00:00:04.000" timing lines), its converter is
     `node "{{vttToMd}}" "<documents folder>/{{rawFile}}" --title "<meeting title>" -o "<documents folder>/{{transcriptFile}}"`,
     then edit `{{transcriptFile}}` in place as the skill says. For any other transcript format, apply the skill's editing
     rules directly and use its output format. Use the attendee list above to fix names.
     Skip the skill's report to the user.
   - If it's only notes or a recorder's summary, copy it to `{{transcriptFile}}` with light tidying, and say at the top
     that it's notes, not a full transcript.
3. **Summarize.** Write `{{summaryFile}}` from `{{transcriptFile}}` (replace it if it exists):
   - **TL;DR**: two or three lines.
   - **Decisions**.
   - **Action items**: `- [ ] Owner: item (due date)`, one line each. Only what someone has to follow up on after the
     meeting: they were asked for it and didn't turn it down, or they committed to doing it. Each one needs an owner
     and a result you could check later, so write what will be done, and for whom if that was said ("Send Dana the
     venue quotes", not "Working on venues").
     These aren't action items; put them under Discussion if they matter:
     - what someone is already doing, has done, or does as part of their job, told as a status update
     - what someone says they need to do or plan to do, when nobody asked for it or is counting on it
     - ideas, wishes and general intentions ("we should", "at some point"), unless someone took them on
     A status update counts only if it comes with a promise ("I'll send it to you by Friday"): then the promise is the
     item. When you aren't sure, leave it out. A few real ones beat a long list, and none is fine.
   - **Open questions**.
   - **Discussion**: brief notes by topic.
   - **Links mentioned**.
   - **Agenda coverage**: only if the meeting has an agenda (below). Which agenda items were covered, and which weren't.
4. **Have the summary checked.** Use a subagent (the Agent tool), so the check is done by fresh eyes and not by you.
   Give it the full paths of `{{transcriptFile}}` and `{{summaryFile}}`, the agenda's items if there is an agenda,
   and the attendee list. Ask it to read the whole transcript and report, without editing anything:
   decisions, action items (with owner and due date), commitments, open questions, numbers, dates and links that the
   summary misses; anything in the summary the transcript doesn't support, or attributes to the wrong person; and
   agenda items marked covered that weren't, or the reverse. Give it the rules for action items in step 3, word for
   word, and ask which listed items break them: no request or commitment in the transcript, or nothing to follow up
   on. Each point with the speaker and timestamp.
   Then fix `{{summaryFile}}` for every point you agree with after checking the transcript yourself. Don't
   add a section about the review to the summary.
5. **Record the action items** in duet-lite: every one in the checked summary, mine and other people's, and nothing
   else. Each with its due date, and the agenda item it came up under if there is one. The owner is the person's name as the attendee list has it, mine included
   ("me" if I'm not on it). One owner each: for shared work, whoever is leading it.
   **Don't add any TODOs.** I decide which action items become TODOs. I often talk about the same work in several
   meetings, sometimes after I've finished it or dismissed it, so check each of my items against my TODOs
   below{{noTodos}}: open ones, and ones I closed in the last {{closedDays}} days ([done] or [dismissed]). If one
   already covers it, even in different words, give the action item that TODO's "taskId", so each shows the other.
   Leave that TODO as it is, closed ones included. If nothing covers it, or the meeting clearly asks for closed work
   to be done again, leave "taskId" null.
6. **Bring the agenda up to date** with what happened, from the checked summary:
   - **Each item that came up:** add a comment on it, in a few lines: what was said, what was decided and by whom, and
     what's still open. Mark it done if it was covered; if it was only touched on, say what's left and don't.
   - **Anything substantial we talked about that wasn't on the agenda:** add it at the end as an item, already done, with
     what came of it in its notes, starting "Not planned:". Skip small talk and logistics.
   - Don't reword, move or delete the items that were there, and don't comment on ones that didn't come up.
   - If the meeting had no agenda, add no items or comments: the summary is enough.
   **If you did this before** (I asked for the summary again), read the action items, agenda items and comments
   that are there first, and add only what's missing. I may have changed, finished or dismissed some: leave those be.

{{actionItemApi}}
{{todos}}
7. If a recap message is expected from me, draft it. Draft only: never send it.

Reply with a short summary of the summary, and nothing about how you made it:
- **TL;DR**: the same two or three lines.
- **Action items with no TODO yet**: mine only, with due dates, so I can pick which to take on.
- **Already on my list**: my TODOs that came up again (#id and title), and which were done or dismissed.
- **Drafts**: where they are.
Leave out a section that has nothing in it. Don't mention the cleanup, the check or what it changed, what you added to
the agenda, or words and speakers you weren't sure of: `{{transcriptFile}}` marks those.

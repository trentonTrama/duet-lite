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
     Don't fix unclear audio into plausible text: mark it uncertain (`[?]` or `[inaudible]`), even if you could guess.
   - If it's only notes or a recorder's summary, copy it to `{{transcriptFile}}` with light tidying, and say at the top
     that it's notes, not a full transcript.
3. **Summarize.** Write `{{summaryFile}}` from `{{transcriptFile}}` (replace it if it exists).
   Rules for all of it:
   - **Names:** use full names from the attendee list. Map nicknames and misheard spellings to them ("Kat", "Cat" for
     Katherine), but only when it's clear who is meant.
   - **Timestamps:** copy them from `{{transcriptFile}}`, don't compute them. Say once, at the top, what they're relative
     to (such as the start of the recording). If it has none, leave them out.
   - **Unclear audio:** never make a garbled or `[?]` span the only support for a decision or an action item.
   - **Read aloud:** when someone reads a document out, such as a list of requirements, a line of it counts only if
     someone confirmed, changed or rejected it. Record what each person changed or questioned.
   - **Separate threads:** don't merge items that have different owners or a different status, such as a bug fix and a
     new requirement on the same screen.
   - **Dates:** never guess one. Keep timing that was stated as text ("before the spring launch"). Work out relative
     dates from the date of the meeting: "Friday" is the first one after it, and "next week" is the week that starts on
     the Monday after it. Show both: "next week (week of 15 Dec)". If no timing was given, write nothing about it.

   Its sections:
   - **TL;DR**: two or three lines. Don't make a proposal sound decided here either.
   - **Decisions**: only what was explicitly agreed, or called by the person with the authority to. Name who agreed or
     made the call, with the timestamp. Silence is not agreement, and an opinion or a suggestion is not a decision.
   - **Proposed / leaning**: proposals and leanings nobody settled, with who proposed each and the timestamp.
   - **Action items**: `- [ ] Owner: item (due date or stated timing) [committed] Speaker, timestamp`, one line each.
     Write what has to happen, as a result you could check later, and for whom if that was said ("Send Dana the venue
     quotes", not "Working on venues"). Tag each one:
     - `[committed]`: the owner said they would do it. The speaker is the owner.
     - `[asked]`: someone asked for it. The speaker is who asked. If they asked nobody in particular and nobody took it
       on, the owner is "No owner".
     Leave out routine work someone is only reporting on, things already finished, and passing ideas or general remarks
     ("we should do that some day").
   - **Suggested follow-ups**: the same format without the checkbox, tagged `[inferred]`: problems, blockers, risks and
     decisions that clearly need a next step that nobody asked for or took on. The speaker and timestamp are those of
     the line it comes from. The owner is "No owner", and you may name who might own it: "No owner (maybe Dana Reyes)".
     Never give someone who wasn't there an item that nobody asked of them, here or under Action items: use "No owner"
     and name them as who might own it.
   - **Open questions**: every question asked that wasn't answered, and every unresolved disagreement, with who held
     which position.
   - **Risks, constraints and dependencies**: including limits on timing, holidays, what must not be done, and what
     waits on something else.
   - **Discussion**: brief notes by topic. Only what isn't in another section.
   - **Links and documents**: only those named in the transcript. Write "named, no URL" when no link was given. Never
     infer a document from the context.
   - **Agenda coverage**: only if the meeting has an agenda (below). Which agenda items were covered, and which weren't.
   Leave out a section with nothing in it.
4. **Have the summary checked.** Use a subagent (the Agent tool), so the check is done by fresh eyes and not by you.
   Give it the full paths of `{{transcriptFile}}` and `{{summaryFile}}`, the agenda's items if there is an agenda, the
   attendee list, the meeting's date, and the rules in step 3, word for word. Ask it to edit nothing, and to work in
   this order:
   1. **On its own first.** Before it opens `{{summaryFile}}`, read the whole transcript and write out the decisions,
      action items and suggested follow-ups it finds by those rules, each with the speaker, timestamp and the line
      quoted. Only then read the summary and compare: what does each have that the other doesn't?
   2. **A verdict per item.** For every decision, proposal, action item, suggested follow-up, open question and risk in
      the summary: supported, partial or unsupported, with the transcript line that shows it quoted. For an unsupported
      one, quote the closest thing that was said, or say that nothing was.
   3. **Specific checks**, each problem with the line quoted:
      - who said it: "said by X" in the summary against who said it in the transcript
      - every timestamp is in the transcript, at that line
      - "all agreed", "the team decided" and the like name every person who actually spoke up to agree
      - tags, owners and due dates are what the transcript supports
      - questions, disagreements, constraints, numbers, dates and links that the summary misses
      - agenda items marked covered that weren't, or the reverse
   Reject any point that comes without a quote. The one exception is "nothing was said": search the transcript for it
   yourself. Check the rest against the transcript too, then fix `{{summaryFile}}` for every point you agree with.
   Don't add a section about the review to the summary.
5. **Record the action items** in duet-lite: every one under Action items in the checked summary, mine and other
   people's, and nothing else. Suggested follow-ups stay in the summary: nobody agreed to them. Leave the tag, speaker
   and timestamp out of the title. Set "dueOn" only when a particular day was given. Otherwise it's null, and any timing
   that was stated goes in the title ("Send Dana the venue quotes before the spring launch"). Add the agenda item it
   came up under if there is one. The owner is the person's name as the attendee list has it, mine
   included ("me" if I'm not on it), or null for "No owner". One owner each: for shared work, whoever is leading it.
   **Don't add any TODOs.** I decide which action items become TODOs. I often talk about the same work in several
   meetings, sometimes after I've finished it or dismissed it, so check each item against my TODOs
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
7. **Give the action items a conversation of their own**, so I can follow up on them apart from the summary. Title it
   "Action items", and tag it with every action item you recorded. In it:
   - **Action items with no TODO yet**: mine, then other people's that I need to follow up on, with their owner. Each
     with its due date or stated timing, if it has one. I pick which to take on.
   - **Suggested follow-ups**: the ones I might want to take on or raise. Say that nobody asked for them.
   - **Already on my list**: my TODOs that came up again (#id and title), and which were done or dismissed.
   Leave out a part that has nothing in it. If the meeting already has that conversation (its tags are action items),
   don't start another: add a message to it with only what's new, or nothing if nothing is. If there are no action
   items at all, don't start one.
8. If a recap message is expected from me, draft it. Draft only: never send it.

Reply with a short summary of the summary, and nothing about how you made it:
- **TL;DR**: the same two or three lines.
- **Decisions**: the ones that matter most, one line each.
- **Action items**: only how many there are and how many are mine. They're in the Action items conversation: don't
  repeat them here.
- **Suggested follow-ups**: only if there were no action items, so they have no conversation to be in. Say that nobody
  asked for them.
- **Drafts**: where they are.
Leave out a section that has nothing in it. Don't mention the cleanup, the check or what it changed, what you added to
the agenda, or words and speakers you weren't sure of: `{{transcriptFile}}` marks those.

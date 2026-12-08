---
name: clean-transcript
description: Clean up a meeting transcript given as a WebVTT (.vtt) caption file — strip cue numbers and timing lines, merge caption fragments into speaker turns, remove rolling-caption repeats, filler words and stutters, and fix obvious mis-hearings — producing a readable Markdown transcript. Use whenever the user provides or points to a .vtt file (Zoom, Teams, Google Meet, YouTube captions) and wants it cleaned, tidied, made readable, or turned into transcript.md.
---

# Clean up a VTT transcript

Turn a raw `.vtt` caption file into a readable, faithful Markdown transcript. Cleaning is not
summarizing: every substantive thing said stays, in the speaker's own words.

## 1. Convert mechanically

Run the bundled converter. It has no dependencies and handles Zoom (`Name: text`), Teams / Meet /
YouTube (`<v Name>`) speaker formats, inline tags, HTML entities, and rolling-caption overlap.

```bash
node .claude/skills/clean-transcript/scripts/vtt-to-md.mjs <input.vtt> -o <draft.md>
```

Options: `--title "Meeting name"`, `--gap <seconds>` (new paragraph when one speaker pauses longer
than this; default 30), `--no-timestamps`.

The script prints `N cues -> M turns, K speakers` to stderr. Check it: zero speakers when the
file clearly has them, or turns ≈ cues, means the speaker format wasn't recognized. Look at a few raw
cues and fix by hand or adjust the script.

## 2. Edit the draft

Read the draft in full, then edit it in place. Work through it in chunks for long files.

Do:
- Remove filler words and verbal tics when they carry no meaning: *um, uh, er, ah, like* (as filler),
  *you know*, *I mean*, *sort of / kind of* (as hedging filler), *right?* tag questions said by habit.
- Collapse stutters and false starts: "I I I think we, we should" → "I think we should". When a
  speaker restarts a sentence with a different idea, keep the second version.
- Fix punctuation, capitalization and sentence breaks. Break very long turns into paragraphs at topic
  shifts.
- Fix clear speech-recognition errors where context makes the intended word certain (product names,
  people's names already spelled correctly elsewhere in the file, technical terms). Use the
  meeting's context (attendee list, project names in this repo's task) when available.
- Merge a turn that was split by a brief interjection ("Yeah." / "Mm-hmm.") back together, and drop the
  interjection, unless it answers a question or signals agreement to a decision.
- Mark unintelligible or garbled stretches as `[inaudible]` and crosstalk as `[crosstalk]`.
- Replace generic labels (`Speaker 1`, `Unknown Speaker`) with real names only when the transcript
  itself makes the identity clear (e.g. someone is addressed by name and answers). Otherwise keep the label.

Don't:
- Summarize, reorder, paraphrase, or "improve" what someone said. Meaning, tone and hedges that matter
  ("I'm not sure, but…") stay.
- Remove anything substantive — numbers, dates, names, commitments, disagreements, jokes that got a reaction.
- Guess at uncertain corrections. If a word is probably wrong but you aren't sure, keep it and add
  `[?]` after it.
- Change timestamps or speaker order.

## 3. Save and report

- Save the result next to the input as `<name>.md` unless the user named a destination. If this is
  for a meeting in this app, the file is `transcript.md` in the meeting's artifacts folder.
- Delete the intermediate draft if it was a separate file.
- Tell the user where it was saved, the length (turns / approximate words), the speakers, and list
  every `[?]` correction you weren't sure of and any speaker labels you left generic, so they can
  check them.

## Output format

```markdown
# Weekly sync

Speakers: Jane Doe, Sam Lee

**[00:00:04] Jane Doe:** Morning, everyone. Let's start with the launch date.

**[00:00:11] Sam Lee:** We're still on track for the 14th. QA signed off on the payment flow yesterday.

**[00:01:02]** The one open item is the Android build, which is waiting on review.
```

A line with a timestamp but no name continues the previous speaker after a long pause.

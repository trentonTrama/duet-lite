# duet-lite

A tiny local clone of a Duet-style threaded task view. Tasks are **your TODOs**; Claude reviews each one,
writes an action plan, and does the safe groundwork (research, drafts). Every task is a Claude Code CLI session.
No database: everything is Markdown files. Runs as a macOS menu-bar app (Electron) or a plain Node server.

```bash
npm install
npm start               # Electron app (window + menu-bar icon), data in ./data
npm run server          # or: plain server only → http://localhost:4317
npm run package         # build dist/duet-lite-darwin-arm64/duet-lite.app
npm test                # offline tests (a fake `claude` stands in for the CLI)
npm run typecheck       # type-check the JavaScript with tsc (no build step)
```

Requires the `claude` CLI, signed in (`claude` → `/login`).

Changing the code? Start with [CLAUDE.md](CLAUDE.md).

## See the API in Postman

duet-lite is being rebuilt around a new API. You can browse it, and try it on a mock server, in the Postman desktop app:

1. **Clone this repo**, then sign in to Postman.
2. In Postman's workspace menu (top left), choose **Create**. Set **Who can access** to *Only you and invited people*,
   and choose **From a local folder**.
3. **Pick the whole repo folder**, not the `postman` folder inside it.
4. **Click the cube above the sidebar** (**Local Items**). Postman opens on its file browser instead.

You should see one item each under Collections, Environments, Documents, Specs, Mocks and Flows. Open
**Documents → Start here** to send your first request.

| If you see | Then |
|---|---|
| Only files and folders | Click the cube (step 4) |
| "No items in this panel" | You probably picked the `postman` folder. Create the workspace again with the repo folder |

Don't use **Publish to Cloud**, or the push icon in the footer: they copy the files to Postman's servers. To run the mock
or change the API, see [docs/postman.md](docs/postman.md).

## Desktop app

- The app runs the server inside itself and shows the UI in its own window. Links open in your browser.
- **Closing the window keeps it running in the menu bar** (two-ring icon), so scheduled tasks keep firing.
  Quit from the menu-bar icon or with ⌘Q.
- Menu-bar icon: open, jump to Scheduled, reveal the data folder, **Launch at login**, quit.
- Only one copy runs at a time. If `npm run server` is already on the port, the app attaches to it instead.
- GUI apps don't get your shell's PATH, so the app borrows your login shell's PATH to find `claude`.
- Data: `./data` with `npm start`; the packaged `.app` uses `~/Library/Application Support/duet-lite/data`.
  Set `DUET_DATA` to point either at the same folder.
- The `.app` is unsigned. The first time, right-click it in Finder and choose **Open**.
- Drag the window by its top bar.

## Notifications and unread

- A task is **unread** (dot, bold title, count badge) when Claude or a schedule posted since you last looked.
  Opening the task while the window has focus marks it read; **Mark unread** puts it back.
  The **Unread** filter lists them, and the window title shows the count.
- The desktop app shows a native notification when a run finishes. Clicking it opens that reply.
  It skips the notification if you're already looking at that task.
  Unread tasks are counted on the dock icon and next to the menu-bar icon.
- Menu-bar icon → **Notify me**: when Claude replies (default), only for scheduled runs, or never.
- In a browser (`npm run server`), the bell in the header cycles the same three settings and uses browser notifications.

## How it works

- **New TODO** → Claude reviews it (`claude -p` in the task's working directory):
  1. works out what "done" means;
  2. writes the artifact `action-plan.md`, a checklist where each step is marked **[Claude ✓]** (done),
     **[Claude]** (it can do it), **[Me]** (needs you: a decision, a review, a send, something only you can
     access) or **[Waiting]** (Claude does it once something happens, "— waiting on: unit authorized");
  3. does the safe work now: looks things up with every connected tool, organizes what it finds,
     and prepares drafts. It never sends, posts or changes anything others can see;
  4. replies with what it did and "Next for you:".

  For example, "Get data for Jane" → Claude gathers Jane's history into an artifact,
  drafts the email, and leaves "review and send the draft" for you.
- The plan is pinned above the thread with a progress count, the number of [Me] steps and the waiting ones.
  **Re-plan** asks Claude to update it from the thread so far; **Edit** opens it as an artifact.

### Working the plan

Steps are interactive, so you can move the plan along without typing instructions:
- **Tick a [Me] step** and Claude continues the plan. It does the [Claude] and [Waiting] steps that this
  unblocks, ticks them, and tells you what's next. Ticking any other step just ticks it.
- **Click a step** to see only what you need for it: the details Claude wrote under it, and the thread it
  points to (Claude ends a step with `→ @@ Thread title`). From there you can:
  - add notes and press **Done — continue plan**, or **Just tick it**;
  - **Ask** a question, which lands in that step's thread.
- **▶ Do it** on a [Claude] step has Claude do it now.
- **🔓 Ready** on a [Waiting] step tells Claude the blocker has cleared. Claude then does the step (for example,
  pulls Jira to confirm it's ticketed) and carries on. Add "what changed" in the step's box if it helps.
- **The plan keeps itself current.**
  - Claude is told to update the plan in every reply that changes anything: tick finished steps, add new
    ones from the conversation, and reword or drop ones that changed.
  - If a reply in a TODO with a plan didn't touch the plan, a quick plan check runs right after. It uses the
    same session, does no other work and posts nothing to the thread. A burst of messages gets one check.
  - The plan header shows when it was last updated and, after a check, what changed.
  - The check costs one short resumed turn. Set `DUET_PLAN_SYNC=0` to turn it off.
- **Finishing a sub-TODO updates its parent.** Marking a sub-TODO done (with any wrap-up notes) posts
  "✓ Sub-TODO done" in the parent's thread. Claude then ticks the matching step, does what that unblocks,
  and tells you what's next.
- In a step's box, ⌘↵ presses its main button and Esc closes it. Each button posts a short line in the thread
  ("✓ Done: …", "🔓 Ready: …"), so the history shows what you did.
  Uncheck "Have Claude plan it…" when creating a TODO to keep it a plain note. Use **Plan it** later.
- Tasks created by a schedule are instructions for Claude, so they skip the TODO framing.
- **The title is optional.** Leave it blank and the TODO is named from its description: a stand-in title
  from your first sentence right away, then a short one from a fast, tool-free Haiku call (about 2 s, a
  fraction of a cent). Claude starts planning once it's named. If you rename it first, your title wins.
  `DUET_TITLE_MODEL` picks another model.

## Projects

For larger bodies of work (a renewal, a launch, a hire) that span many TODOs.

- **Projects** in the sidebar (**P**) lists them with open/done counts, progress and unread.
  Each has a short **key** like `ACME`, made from the name and editable, shown as a badge on its TODOs.
- The **brief** (goal, deadline, people, links, constraints) goes to Claude on every TODO in the project,
  along with the list of the project's other TODOs, so each run sees the bigger picture.
- Put a TODO in a project from the New TODO form or the picker under a TODO's title.
  New TODOs and actions started from a project page, or while the sidebar is filtered to a project, land in it.
  Follow-ups Claude adds stay in their project.
- **Context folder** (optional, in the project's Settings): a folder of reference material such as notes,
  specs, past decks or exports. Every Claude run on a TODO in the project can read it (it's added with
  `--add-dir`) and gets a list of its files, with instructions to read what's relevant, say which files it used,
  and not change the folder unless you ask. The project page lists the files (hidden folders and `node_modules`
  are skipped); click one to preview it. If the folder is moved or deleted, the page says so and Claude mentions it.
- Optional per-project working directory for its TODOs. Status: active, paused or done (done projects drop out of pickers).
- Deleting a project keeps its TODOs; they just leave the project.
- Stored as `data/projects/<0001-slug>/project.md` (brief is the body); a TODO's `task.md` has `project: <id>`.

## Meetings and the calendar

**Calendar** in the sidebar (**M**) shows your meetings by week: a time grid, with an agenda list on the left.

- **Where meetings come from.** **↻ Sync** asks Claude to read your calendar (Google Calendar, through your
  claude.ai connector or any calendar MCP) and your meeting recorders (Zoom cloud recordings, and Meet, Notion,
  Gong, Otter, Fireflies or Granola if you have them). It only reads. A recording is attached to its calendar
  event, matched on the Zoom meeting number or on time and title. A recording with no event shows up as its own meeting.
  A week syncs on its own when you open it and it hasn't synced in the last hour. Meetings that aren't on any calendar
  (in person, a phone call) can be added with **＋ Add meeting**.
- **Agenda: 🗒 Draft agenda.** Claude writes `agenda.md`: a one-line goal, then time-boxed items with owners and the
  outcome each one needs (decide, align or inform), pre-reads and decisions needed. The time boxes fit the meeting's length.
  Open items from earlier meetings in the series carry over. Then make it yours:
  - **✎ Edit** it in place (Markdown; ⌘↵ saves). Live refresh pauses while you edit, and leaving with unsaved changes asks first.
  - **Improve**: tell Claude what to change ("pricing first", "fit it in 25 minutes"), or use a chip: *Fit it to the time*,
    *Sharper outcomes*, *Add owners*, *Carry over open items*, *Shorter*. Claude edits the file in place and keeps your own edits.
  - **💬 on an item** (the button at the end of each numbered item) to comment on just that item: ask about it, or ask
    for a change ("make this 15 minutes", "Raj should own this"). The thread shows under the item, with a count on its 💬,
    and in the main thread. Claude answers there, or edits only that item. Comments attach to the item's bold title: if an
    item is renamed or removed, its comments move to "other comments on the agenda".
    The **Ask Claude** switch in the comment box decides who it's for: on, Claude answers or makes the change; off, it's a
    plain note (marked "note") that Claude doesn't reply to. The switch remembers your last choice. Notes still reach
    Claude later: when you ask it something in the same thread, and when it drafts or improves the agenda.
  - **💬 Comment** on a section or passage, like any document.
  - **✉ Draft a message to attendees** with the agenda in it (draft only), or **↻ Start over**.
  Prep reads the agenda and points out gaps. After the meeting, the summary says which agenda items were covered.
- **Before a meeting: 📝 Prepare.** Claude writes `prep.md`: the goal, where things stand, open items from
  earlier meetings in the series, who's who, talking points and questions, decisions needed, and what to read first.
  It uses the invite, the series history (earlier summaries and the TODOs you took from them), the project brief
  and context folder, and Slack, email, Jira and docs. It can draft an agenda or pre-read, as a draft only.
- **After a meeting: 🎙 Pull transcript & summarize.** Claude finds the transcript in Zoom (or another recorder) and saves
  it untouched as `transcript-raw.md`. It then cleans it up with the bundled `clean-transcript` skill (VTT captions go
  through its converter first) into `transcript.md`: speaker turns, no filler or stutters, obvious mis-hearings fixed,
  unsure words marked `[?]`. From that it writes `summary.md` (TL;DR, decisions, action items with owners, open
  questions, notes by topic). A subagent then reads the whole transcript against the summary and reports anything
  missed, unsupported or misattributed, and Claude fixes the summary before taking TODOs from it. Each action item that
  is yours becomes a TODO in the task list, marked "📅 from <meeting>". Claude can draft a recap message, as a draft
  only. No recording? Use **Paste transcript or notes** (a pasted .vtt works too) and Claude works from what you paste.
  **↻ Summarize again** reuses the saved original instead of pulling it again.
- **Ask about this meeting.** Type a question on the meeting page, or pick one (decisions, what I committed to,
  disagreements, what was left open). Claude answers in the meeting's conversation from the transcript, quoting the
  lines with speaker and timestamp, and says so when the transcript doesn't settle it.
- **Each meeting has a conversation.** Once you prepare or summarize a meeting, its page gets a thread like any TODO's,
  so you can ask follow-ups. Prep and summary show on the page, where you can open them to edit or comment.
  These conversations live under Calendar, not in the task list.
- **Series.** Recurring meetings are grouped into a series. **🔁 Series** shows every meeting in it, and the meeting
  page lists the others with their notes.
- **Projects.** Pick a project on the meeting page, for that meeting or for the **whole series** (future ones included).
  Sync suggests a project when a meeting is clearly about one, and **Link to ACME?** accepts it. The meeting's conversation
  then gets the project brief and context folder.
  A project page lists its upcoming and recent meetings, and **All in calendar →** opens the calendar filtered to them.
- Stored in `data/meetings/events.json` (what sync found) and `links.json` (your project links, and which meeting has a
  conversation). Each conversation is a task folder with `meeting: <id>` in its `task.md`.

## Context and memory

**Memory** in the sidebar (**R**) holds what Claude should know about you on every run, in every TODO, meeting
conversation and schedule. Both are added to the system prompt, so a change applies from the next message.

- **About me (context)** is what you tell Claude up front: your role and team, the people you work with, how you
  like things written, what never to do. One Markdown document; **Write it** starts from a template. ⌘↵ saves.
- **Memories** are short facts learned along the way, one per file, each with a kind: 👤 person, ⭐ preference,
  📌 fact, 🔁 process or 💡 lesson.
  - **Claude saves them as it works** (through the local API) when it learns something that will matter on future
    TODOs, and says "Saved to memory: …" in its reply. It updates an existing memory rather than adding a near-duplicate,
    and saving with the same title as an active memory updates that one.
  - **Review.** What Claude saves or changes is marked **new** (count on the Memory tab, **To review** filter).
    **✓ Keep**, **Edit** or **Delete** it from the list or the memory's page. **Keep all** clears the queue.
  - **Turn auto-save off** on the Memory page and Claude suggests memories in its reply instead of saving them.
  - **Wrapping up a TODO** with lessons learned also saves the lessons (and anything learned about you or the
    people involved) that apply beyond that TODO.
- **What gets sent.** Pinned memories first, then the ones tied to the TODO's project, then the most recently updated,
  up to `DUET_MEMORY_BUDGET` characters (12k by default, about 3k tokens). Claude can search the rest.
  **👁 See exactly what Claude gets** shows the text for a TODO in any project.
  - **Applies to** a project: only that project's TODOs get it.
  - **📍 Pin** keeps it in every run even when memory is full. **Archive** stops sending it without deleting it.
- **Only this memory.** Runs turn off the `claude` CLI's own auto-memory (`~/.claude/projects/…/memory/`), so
  "remember this" always lands here, where you can see it. Claude says so if a save fails.
- **Packaged app:** `dist/…/duet-lite.app` carries its own copy of the server. Rebuild it (`npm run package`) after
  pulling, or memory saves fail against the old copy.
- **No secrets.** Memories that look like a password or an API key are refused, and Claude is told not to save
  passwords, keys or sensitive personal details (health, finances, family).
- Stored in `data/memory/`: `context.md`, one `0001-slug.md` per memory (frontmatter: title, kind, project, pinned,
  status, author, from, reviewed) and `settings.json`. Edit them by hand if you like; the page refreshes live.

## Wrapping up and lessons learned

- Setting a TODO to **Done** opens a wrap-up box: add final notes (typed or dictated). They're kept as a
  "Wrap-up notes" comment in the thread.
- If Claude worked on the TODO, it then writes `lessons-learned.md` for that task: outcome, what helped,
  what it could have done better, and what to do differently next time. Your notes count most.
  It only reflects; it takes no new actions.
- Lessons are pinned at the top of a done TODO. **Ask Claude for lessons learned** runs it later if you skipped it.
- Each lesson lives in that TODO's artifacts; the ones that apply beyond it are also saved to [memory](#context-and-memory).

## Deleting a TODO

- **Delete** next to a TODO's status removes one you don't want, such as one Claude generated.
- If Claude is working on it, the run is stopped first. Its sub-TODOs stay and become top-level TODOs.
- The folder moves to `data/trash/tasks/`; move it back into `data/tasks/` (dropping the timestamp suffix) to restore it.
  Its number isn't reused, so links to it never point at a different TODO.
- A meeting's conversation can't be deleted.

## Actions (one-click prompts)

Buttons for things you do often, like "After a meeting":

- **New TODO** actions (sidebar buttons and the menu-bar menu) create a TODO from the prompt; Claude plans and works it.
- **On this TODO** actions (buttons under the Claude bar) post the prompt into the open TODO's thread.
- An action can **ask first** ("Which meeting?"). You answer in a box that takes voice, and the answer is
  added to the prompt and used to name the TODO.
- **A** opens the action palette (then **1**–**9**); **＋** or **Manage actions** adds and edits them.
- Each action is a Markdown file in `data/actions/`. Three starters are created the first time:
  - **📝 After a meeting:** finds the meeting, gathers notes, saves `meeting-notes.md`, adds a TODO for each of
    your action items, and drafts the follow-up without sending it;
  - **✉️ Draft a reply;**
  - **🔎 Dig deeper.**

### Sub-TODOs

Claude can add TODOs to your list, for example the action items from a meeting, through the local API.
They become **sub-TODOs** of the TODO they came from. You can add your own with **+ Add sub-TODO** on a TODO.
- **One level deep.** A sub-TODO of a sub-TODO hangs off the top-level TODO instead.
- **Sidebar.** Sub-TODOs are threaded under their parent. "▸ 3 sub-TODOs · 1 done" folds and unfolds them; a
  folded parent shows its sub-TODOs' unread count. If only a sub-TODO matches the filter, its parent still
  shows, dimmed, so you keep the context.
- **On the parent.** A Sub-TODOs panel lists each one with its status and the gist of Claude's latest message.
  Each sub-TODO links back to its parent ("↳ sub-TODO of #12").
- **Limits** keep Claude from snowballing:
  - at most 8 sub-TODOs per TODO get Claude;
  - sub-TODOs can't add their own;
  - extras are created as plain notes, and **Plan it** brings Claude in. Ones you add yourself aren't limited.

## Voice

- Wrap-up notes and an action's "ask first" box have a mic too.
- Press **V** (outside a text field) to start a TODO by voice: the form opens and dictation starts in the description.
- Every comment and reply box has a mic button. Click it again, or post, to stop.
- **Desktop app:** uses macOS Dictation (System Settings → Keyboard → Dictation), so it runs on-device
  and the app needs no microphone permission. Press Done or Esc on the dictation popup, or leave the field, to finish.
- **Browser:** uses the browser's speech recognition (Chrome, Edge, Safari) and asks for the microphone.
  Firefox has none, so the button is hidden there.

## Open questions

Claude lists what it needs from you at the end of each plan: `- [ ] **[?]** What's the budget? — options: $10k | $15k`.
It asks only what blocks or changes the plan, one thing per question. Where there are obvious choices, it
offers them as options.
- **Answer inline.** Click an option, or type and press ↵ (there's a mic too). The answer goes into the plan at
  once (`— answer: $15k`). Claude then updates the plan and does what the answer unblocks.
- **Apply without Claude.** Type an answer and press **Apply** (or ⇧↵; shift-click an option) to record it in
  the plan without sending it to Claude. Claude sees it the next time it works on the plan.
- **Dismiss.** **Dismiss** strikes a question out (`— dismissed`) when it isn't relevant or is too granular to
  decide. It leaves the open list and Claude isn't told; Claude won't ask it again and uses its judgment instead.
- **Answers are batched.** Answers you give while Claude is busy, or in quick succession, reach it together
  in one message.
- **Across parent and sub-TODOs.** A TODO's **Open questions** panel lists every unanswered question in its
  family (the top-level TODO and all its sub-TODOs). This TODO's come first, then the others, labeled with
  where they're from. Answer any of them from there.
- **Everywhere at once.** Press **Q**, or the "? N open questions" button in the sidebar, for an inbox of every
  open question, grouped by top-level TODO. The **Questions** filter shows just the TODOs that have some. Rows
  show `? 2`, and a folded parent shows its sub-TODOs' total.
- Older plans with a plain "Open questions" list work too.

## Threads

A TODO's conversation is a list of **threads**, one per thing to talk through.
- **Collapsed by default.** Each thread shows its title and first paragraph, with its reply count and the latest
  reply. **Click it** to see the full details and the replies, with a reply box ready. Esc or **Collapse** folds it.
- **Claude splits replies into threads.** When a reply covers several separate things (a draft to review, an open
  question, a finding), Claude starts each with an `@@ Title` line. Each becomes its own thread, so you can
  answer them one at a time. Claude is told to lead every message with a one- or two-sentence summary.
- **Replies stay in their thread.** Claude's answer to a reply lands in the same thread, never as a new one. In a
  thread, Claude is told which thread it's in and doesn't split.
- **New threads.** The box at the bottom starts a new thread; Claude answers in it.
- **New messages.** Messages you haven't seen are marked **new**. If the newest thread has some, it opens when
  you open the TODO. **Expand all** and **Collapse all** sit above the list.
- **How it runs.** It's all one Claude session per TODO (`claude -p "<message>" --resume <session>`), so Claude
  remembers every thread. Messages sent while Claude is busy are queued. **Stop** kills the run. Turn the
  **Claude** toggle off to leave plain notes.

## How Claude runs

Every run is a fresh `claude -p` process with:

- `--permission-mode auto`: safe actions run, risky ones are blocked, nothing waits on a prompt.
- `--chrome`: Claude in Chrome tools when the extension is connected (`DUET_CHROME=0` to turn off).
- Your normal user/project setup: skills, plugins, CLAUDE.md, user/project MCP servers and claude.ai connectors.
- A **clean environment**. If the server is started from inside the Claude desktop app, app-specific variables
  are stripped, and `MCP_CONNECTION_NONBLOCKING=false` makes Claude wait for MCP servers before starting.
  (Non-blocking MCP connections are one likely reason earlier background runs had no MCPs.)

Each task shows what the last run actually loaded: mode, connected MCP servers, tool and skill counts.
It turns red when no MCP servers connected.

> **claude.ai connectors (Slack, Jira, Gmail, …) need the CLI signed in with your claude.ai account.**
> Run `claude` in a terminal and use `/login` if runs report "OAuth session expired",
> then `claude mcp list` should show the `claude.ai …` servers.

## Scheduled tasks

The **Scheduled** tab in the sidebar runs a prompt for you automatically.

- **When:** every N minutes, hourly, daily, weekdays, weekly, monthly, or any 5-field cron expression
  (`minute hour day-of-month month day-of-week`, local time). The editor previews the next three runs.
- **Each run** either **creates a new task** (titled with the run time, clean context each time) or
  **posts the prompt into an existing task's thread** (Claude remembers earlier runs; context grows).
- **Run now** runs it by hand any time. **Run history** links to each run's task or comment.
- Runs use the same runner as everything else: auto mode, MCP connectors, artifacts, and **drafts only**.
- Schedules fire only while duet-lite is running. A run missed while it was closed happens **once** at the
  next start (marked `catch-up`), not once per missed slot.

Stored as files: `data/schedules/0001-morning-digest/schedule.md` (settings in frontmatter, the prompt as the
body) and `runs.jsonl` (one line per run). Editing `schedule.md` by hand takes effect on the next tick.

## Commenting on documents

Open a text artifact (a Markdown doc, a draft, notes) to comment on it, or on part of it:
- **On a passage.** Select text and click **💬 Comment on this**. The passage is quoted with your comment.
- **On a section.** Each heading's section has a 💬 button in the margin. It shows a count once the section
  has comments; click it to see them and add another.
- **On the whole document.** Use the button above the document.
- **Where comments go.** Each comment becomes a thread tagged with the file, section and quote. It shows under
  its section in the document and in the TODO's thread ("📝 proposal.md › Budget").
- **What Claude does.** Claude answers in the same thread. If you asked for a change ("budget went up to 15k"),
  it edits the file directly and says what it changed, and the document updates in place.

## Artifacts and links

Each task has three tabs: **Thread**, **Artifacts** and **Links**.

- **Artifacts** are plain files in the task's `artifacts/` folder. Every run tells Claude where that folder is
  (and grants access with `--add-dir`), so asking it to "organize this into a Markdown file" saves a file there.
  A Claude reply that creates or changes an artifact shows a chip (`report.md · new` / `updated`) that opens it.
- The viewer renders Markdown (tables, task lists), CSV/TSV as tables, JSON pretty-printed, images and PDFs.
  HTML is shown in a sandboxed frame. **Edit** opens a text editor (`⌘S` to save); **Raw**, **Copy path** and
  **New artifact** are there too. Edits made in your own editor show up live.
- **Links** collects every URL from the description, the thread and the artifacts, newest first, with where
  each came from (click to jump to that comment or artifact). **Save as links.md** turns the list into an artifact.
- Deep links: `#/t/3/artifacts`, `#/t/3/a/report.md`, `#/t/3/links`, `#/t/3/c/<comment id>`.

## Drafts only: never send

Jira updates, Slack messages, emails, calendar invites, shares and comments others will see are
**never sent directly**. Claude writes drafts instead. Three independent layers:

1. [`claude-policy.md`](claude-policy.md) is appended to the system prompt on every run (edit it freely).
2. `--disallowedTools`: tools the policy matches are removed from Claude entirely. The list lives in
   `data/blocked-tools.json` and grows automatically as new connectors appear in a run's tool list.
3. [`hooks/drafts-only.js`](hooks/drafts-only.js): a PreToolUse hook that blocks any matching MCP tool
   not yet on that list. Rules are in [`hooks/policy.js`](hooks/policy.js); tools with "draft" in the name are allowed.

### Slack and Jira: sent only with your approval, every time

Slack and Jira/Confluence (Atlassian) write tools are the one exception, and each call needs your yes:

1. They are left off the `--disallowedTools` list so Claude can try them. The hook blocks every call and
   saves it to `data/approvals/<id>.json` as **pending**, with the exact tool and input.
2. The TODO shows an **Approvals** panel (and the list a "⏳ to approve" chip) with that exact payload.
   **Approve & send** asks once more, then starts a run that is told to make that one call.
   Only the app can approve: Claude's runs can't call the approval endpoint (see [Who can use the local API](#who-can-use-the-local-api)).
3. In that run, and only there (`DUET_APPROVAL_ID`), the hook lets the call through if tool and input match
   the approved ones exactly, and marks the approval **used** so it can't be replayed. If the run doesn't make
   that exact call, the approval becomes **failed** (Retry to try again). **Reject** sends nothing; a reason
   you type goes to Claude so it can revise.

The hook fails closed: any error blocks the call. Email, calendar invites, shares and other trackers stay
drafts-only. Which tools count is `approvable()` in [`hooks/policy.js`](hooks/policy.js).

### Who can use the local API

The server listens only on `127.0.0.1`, and it also refuses:

- **Other websites.** Requests must be addressed to `localhost:<port>` or `127.0.0.1:<port>` (which stops DNS
  rebinding), browsers may call `/api` only from duet-lite's own pages, and writes must be JSON.
- **Claude's runs doing more than their job.** The app's window carries a token that's new each time the server
  starts and never reaches Claude's runs. Without it, a caller can read and can only do what Claude is told to
  do: add TODOs, add notes to TODOs, link related TODOs, and save or correct memories (marked as Claude's, so you
  review them). Approving, deleting, schedules, actions, projects and settings need the app.
- **Browser mode:** `npm run server` prints a link with `?token=…`. Open that link once per server start. Without
  it, the page works but approving, deleting and changing settings say to open it.
- The desktop app has the token when it starts the server itself. If it attaches to a server started elsewhere,
  open that server's link for those actions.

## Context

Each task is one Claude session. Every comment resumes it (`--resume`), so Claude keeps the full
thread history. The session transcript lives in `~/.claude/projects/<task working dir>/<session>.jsonl`,
so keep a task's working directory stable.

The Claude bar on each task shows the current context size (amber over 100k, red over 200k), plus:

- **Compact**: runs `/compact` on the session. Older turns become a summary; same session, Claude keeps going.
- **Fresh start**: Claude writes a handoff summary (saved as `handoff.md` in the task folder), the session
  is retired (its id is kept under `previousSessions`), and your next message opens a new session that starts
  from the task description and that handoff.

Every run pays roughly 35k tokens of fixed overhead (system prompt, tools, skills). Resuming within the
prompt-cache window is cheap, so keep one session per task and start a new task for a new topic.

## Storage (all plain Markdown)

```
data/tasks/0001-fix-login-bug/
  task.md                      # frontmatter: id, title, status, cwd, session, claude, from (parent TODO),
                               #   meeting (a meeting's conversation), fromMeeting (action item from one)
  comments/2026-12-07T15-01-23-781Z-abf296.md   # frontmatter: id, parent (thread), title, author, artifacts
  artifacts/report.md          # files Claude or you create; any type
  handoff.md                   # written by "Fresh start"
```

You can edit, grep, or git-commit these files. The UI refreshes live when they change on disk.

## Keys

`⌘K` jump to task · `N` new task · `J`/`K` next/prev · `C` comment · `Q` open questions · `M` calendar · `R` memory · `/` filter · `⌘↵` send · `#12` links task 12

## Config (env vars)

| Var | Default | |
|---|---|---|
| `PORT` | `4317` | |
| `DUET_DATA` | `./data` | where tasks live |
| `DUET_CWD` | current dir | default working directory for new tasks |
| `DUET_PERMISSION_MODE` | `auto` | passed to `claude --permission-mode` |
| `DUET_CLAUDE_ARGS` | | extra args, e.g. `--model opus --allowedTools Bash(git:*)` |
| `DUET_CLAUDE_BIN` | `claude` | |
| `DUET_CHROME` | `1` | `0` drops `--chrome` |
| `DUET_PLAN_SYNC` | `1` | `0` turns off the automatic plan check after conversations |
| `DUET_MEETINGS_AUTO_SYNC` | `60` | minutes before a week you open syncs again on its own; `0` = only the Sync button |
| `DUET_MEMORY_BUDGET` | `12000` | characters of memory sent on each run (context is extra) |
| `DUET_MEETINGS_MODEL` | | model for calendar sync, e.g. `sonnet` (default: your usual model) |

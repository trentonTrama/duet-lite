# duet-lite

A local task tracker for the Mac where each **TODO** is a Claude Code session. Claude plans a TODO, does the safe
groundwork (research, drafts) and tells you what's left for you. It drafts, and never sends anything without your yes.

It runs on your computer only: a desktop app around a local server, with your data in a SQLite database and a folder of
files.

## Get started

You need a Mac, [Node](https://nodejs.org) 24, and the `claude` CLI, signed in (run `claude`, then `/login`).

```bash
npm ci
```

```bash
npm run package
```

That builds `dist/desktop/duet-lite-darwin-arm64/duet-lite.app`. It isn't signed, so the first time, right-click it in
Finder and choose **Open**. After pulling changes, quit it and build it again.

- It lives in the menu bar. Closing the window keeps it, and your schedules, running. Only one copy runs at a time.
- Its data is in `~/Library/Application Support/duet-lite-desktop/data`. **Data** in the menu-bar menu opens it.
- The menu also has your one-click prompts, **Notify me** (every reply, only scheduled runs, or never) and
  **Launch at login**.

To run it from the source instead, quit the app and use `npm start`. Its runs are real and billed too, and its data is in
`.dev-data/`.

**Changing the code?** Start with [CLAUDE.md](CLAUDE.md) (its Process section covers issues, review, screenshots and docs), and try things with `npm run dev:desktop`: it uses throwaway
data and a fake `claude`.

## What it does

### TODOs

- **Add one** (**N**), and Claude works out what done means, writes a plan and does what it safely can. Leave the title
  blank and it's named from the description. Turn **Claude** off on a TODO to keep it a plain note.
- **Work the plan.** Each step is yours (**Me**), Claude's (**Claude**), or Claude's once something happens
  (**Waiting**). Tick one of yours and Claude carries on from there; **Do it** and **Ready** hand it a step now. Open a
  step for its details, or to add notes. Claude keeps the plan up to date as you talk.
- **Answer its questions.** Pick an option or type. **Apply** records an answer without telling Claude yet, and
  **Dismiss** leaves it to Claude's judgment. **Q** lists every open question.
- **Talk in threads.** A TODO can have any number, one for each thing to settle. Claude splits a long reply into them.
- **Break it up.** A TODO can have sub-TODOs, one level deep. Claude can add them too; finishing one updates its
  parent's plan.
- **Wrap up.** Setting a TODO to **Done** takes your final notes, and Claude can write what it learned.

**Compact** summarizes a long session in place. **Fresh start** has Claude write a handoff, then starts a new session
from it. The bar on each TODO shows how much context it's using and which tools the last run had.

### Artifacts

What the work produces: Markdown, CSV, JSON, images, PDFs, or HTML in a sandbox. They're files, so your own editor works
too, and changes show up live. Comment on a passage, a section or the whole document, and Claude answers there or makes
the change.

### Conversations and agents

Like a chat with several colleagues, most of them AI. A conversation can stand alone, with one or more **agents**, each
with its own instructions. Mention one (`@researcher`) and it answers; otherwise the first one does. Tag what it's about,
and turn what comes out of it into TODOs.

### Calendar and meetings

- **Sync** has Claude read your calendar and meeting recorders, through your connectors. It only reads. Add a meeting
  that isn't on a calendar by hand.
- **Before:** Claude drafts an agenda, which you change or comment on item by item, and prepares you for the meeting.
- **After:** Claude finds the transcript (or you paste one), cleans it up, and writes a summary that keeps what was
  agreed apart from what it suggests.
- **Action items** are listed by owner. You decide which become TODOs.

### People

Everyone you meet with, added as your calendar syncs. A person's page has what they agreed to do in every meeting and
the TODOs for it, the meetings you had with them, and your conversations about them. **Talk about** someone starts a
conversation whose agents can read all of that. Click a name on a meeting to open their page.

### Projects

Group TODOs, meetings and conversations under a project. Its brief, and the files in its context folder, go to Claude on
every run in it.

### Memory

**About me** is what you want Claude to always know. **Memories** are short facts it picks up as it works. Review what it
saves, pin what matters, limit one to a project, or turn auto-save off. Anything that looks like a password or key is
refused.

### Schedules and prompts

- **Schedules** run a prompt on their own, as a new TODO each time or in one that exists. They run only while duet-lite
  is open; one missed meanwhile runs once when you open it again.
- **Prompts** are your one-click requests, such as "After a meeting". **A** opens them.

### Settings

Calendar sync, auto-save, and your own additions to Claude's instructions. The built-in prompts are shown there too. Your
additions can't loosen the rules below.

### Keys

| Key | |
|---|---|
| `⌘K` | Jump to a TODO |
| `N` | New TODO (on Scheduled, a new schedule) |
| `V` | New TODO by voice |
| `J` `K` | Next and previous TODO |
| `/` | Filter TODOs |
| `C` | Write a comment |
| `Q` | Open questions |
| `A` | Prompts |
| `M` `P` `R` | Calendar, projects, memory |
| `⌘↵` | Send |
| `⌘[` `⌘]` | Back and forward |

`#12` in text links to TODO 12. Boxes you write in have a microphone: macOS Dictation in the app, and the browser's speech
recognition in a browser that has it.

## Drafts only: never send

Email, calendar invites, shares, comments and other trackers are **never** sent or changed for you. Claude writes a draft
instead. Three layers enforce it, so none relies on another:

1. **The policy**, [`apps/server/prompts/policy/system.md`](apps/server/prompts/policy/system.md), ends every run's
   instructions.
2. **Blocked tools** are taken away from Claude (`--disallowedTools`). duet-lite learns new ones from each run's tools.
3. **The hook**, [`apps/server/hooks/drafts-only.mjs`](apps/server/hooks/drafts-only.mjs), is asked before every
   connector call. If anything goes wrong, the call is blocked.

**Slack, Jira and Confluence** are the one exception, and only with your approval each time. Claude's call is held, and
you see exactly what it would send. Approving asks you twice. Then that exact call can be made once, in a run started for it.

**Who can use the API.** The server listens on `127.0.0.1` only, and refuses other websites. Approving, deleting and
changing settings need the app's token, which is new at each start and never reaches Claude's runs. A run gets its own
token, which works only for what it's working on and stops when it ends.

## How Claude runs

Each run is a `claude -p` process with your usual setup: skills, plugins, `CLAUDE.md`, MCP servers and claude.ai
connectors. It uses `--permission-mode auto`, so safe actions go ahead and risky ones are refused. Runs in one TODO or
meeting go one at a time and continue the same session.

If a TODO says **MCP: none connected**, or a run says your session expired, run `claude` in a terminal and use `/login`.
`claude mcp list` then shows your connectors.

## Your data

| In the data folder | What |
|---|---|
| `duet.db` | Everything except files: TODOs, messages, plans, meetings, memories, schedules |
| `tasks/`, `meetings/`, `conversations/` | Artifacts, in a folder for each TODO, meeting or conversation |
| `runs/` | Each run's log |
| `trash/` | The files of what you deleted |
| `backups/` | A copy of the database from before each update to its structure |

## Configuration

Environment variables, all optional:

| Variable | Default | |
|---|---|---|
| `DUET_DATA` | The data folder above, or `.dev-data/` from the source | Where the data is kept |
| `DUET_CWD` | The folder the server runs in | Where Claude works when a TODO doesn't say |
| `DUET_PERMISSION_MODE` | `auto` | Passed to `claude --permission-mode` |
| `DUET_CLAUDE_BIN` | `claude` | The CLI to run |
| `DUET_PORT` | `4320` | The packaged app's port. From the source, it's `PORT` |

## For developers

| Folder | What |
|---|---|
| `apps/server` | The backend: Fastify, Prisma and SQLite. The only part that starts `claude` |
| `apps/web` | The frontend: React. Works in a browser too |
| `apps/desktop` | Electron: the window, the menu bar, and starting the backend |
| `packages/contract` | Types, validators and API client, generated from the API spec |
| `packages/design-system` | How it looks |
| `postman` | The API spec, its Postman collection and a mock server |

- [CLAUDE.md](CLAUDE.md): the rules, the commands and how to make a change
- [docs/product/](docs/product/README.md): what each part does and how to use it
- [docs/data-model.md](docs/data-model.md): what duet-lite keeps, and how it fits together
- [docs/postman.md](docs/postman.md): the API, the mock, and opening it in the Postman app
- [docs/design-system.md](docs/design-system.md): colors, type and components

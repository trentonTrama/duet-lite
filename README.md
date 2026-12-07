# duet-lite

A tiny local clone of a Duet-style threaded task view. Every task is a Claude Code CLI session.
No database, no dependencies: just Node and the `claude` CLI.

```bash
node server.js          # → http://localhost:4317
```

## How it works

- **New task** → runs `claude -p "<title + description>"` in the task's working directory.
- **Comment on a task** → runs `claude -p "<comment>" --resume <session>`, so the whole thread is one Claude conversation.
- Claude's reply is posted as a comment, threaded under the comment that triggered it.
- Comments sent while Claude is busy are queued. **Stop** kills the run. Turn the **Claude** toggle off to leave plain notes.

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
  task.md                      # frontmatter: id, title, status, cwd, session, claude
  comments/2026-12-07T15-01-23-781Z-abf296.md   # frontmatter: id, parent, author, artifacts
  artifacts/report.md          # files Claude or you create; any type
  handoff.md                   # written by "Fresh start"
```

You can edit, grep, or git-commit these files. The UI refreshes live when they change on disk.

## Keys

`⌘K` jump to task · `N` new task · `J`/`K` next/prev · `C` comment · `/` filter · `⌘↵` send · `#12` links task 12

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

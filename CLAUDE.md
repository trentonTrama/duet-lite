# duet-lite: guide for coding agents

> **Working a TODO, meeting or schedule from inside duet-lite?** (Your system prompt says "in duet-lite".) This file is
> about changing duet-lite's own code. Unless that's the task, ignore it.

A local, file-backed task tracker where each TODO is a Claude Code CLI session. Node + plain Markdown files, shown in an
Electron window or a browser. [README.md](README.md) is the user guide;
[docs/maintainability-plan.md](docs/maintainability-plan.md) is where the code is heading.

## Commands

```bash
npm ci            # dev dependencies (Electron, TypeScript); the server and the tests run without them
npm test          # node:test; offline, a fake `claude` stands in for the CLI. Must be green before a PR
npm run typecheck # tsc over the plain JS; nothing is emitted. CI runs it, and it must be green too
npm start         # Electron app, real data in ./data, real `claude`
npm run server    # same in a browser, on http://localhost:4317
npm run package   # build the .app (it carries its own copy of the server)
```

`npm start` and `npm run server` (and the `duet-lite` preview in `.claude/launch.json`, if you have one) start **real,
billed Claude runs** with the user's connectors, and fire due schedules. To try a change, use throwaway data and the
fake CLI:

```bash
d=$(mktemp -d) && PORT=4399 DUET_DATA="$d" DUET_CWD="$d" DUET_CLAUDE_BIN="$PWD/test/fixtures/fake-claude.mjs" DUET_CHROME=0 DUET_PLAN_SYNC=0 npm run server
```

Open the `?token=…` link it prints: without the token, the page can't approve, delete or change settings.

## Module map

| Path | What's there |
|---|---|
| `server.js` | The whole server: storage, domains, Claude runner, prompts, HTTP routes |
| `public/index.html` | The whole UI: CSS, then client JS that builds HTML strings into `innerHTML` |
| `hooks/policy.js` | Drafts-only rules: `verdict(tool)`, `approvable(tool)`. Used by the hook and the server. **Protected** |
| `hooks/drafts-only.js` | The `PreToolUse` hook that enforces them in every run. **Protected** |
| `claude-policy.md` | Policy text added to every run's system prompt. **Protected** |
| `lib/cron.js` | 5-field cron: parse, next run, description |
| `electron/main.js`, `preload.cjs` | Desktop shell: window, menu bar, notifications. Imports `server.js` in-process |
| `.claude/skills/clean-transcript/` | Not dev tooling: the app's meeting runs use it by path |
| `test/` | `*.test.js` (hook, policy, API security), `fixtures/fake-claude.mjs` |

The two big files are split by `// ---------- section ----------` comments. List them, then read only the one you need:

```bash
grep -nE '^// -{6,}' server.js public/index.html
```

How it fits together:
- **A run:** `addComment`, `createTask` or a button calls `enqueue(taskId, job)` → `drain` → `runClaude` (by `job.kind`) →
  `invokeClaude`, which spawns `claude -p`, reads its stream-json, and has the result written as a comment.
- **Live refresh:** `fs.watch` on the data folders → `broadcast()` → SSE on `/api/events` → the UI's `load()` re-reads
  everything and re-renders. `load()` skips rendering over an edit in progress; a new editor needs the same check.
- **Importing `server.js` starts it:** it makes the data folders, listens, and starts the scheduler. A test can't import
  its functions; it spawns the server, like `test/api-security.test.js`.
- **Defined on both sides:** `isClosed` and the statuses are in `server.js` and `index.html`. Change both.

## Invariants

Break one of these only if the issue says to.

**Nothing goes out without the user**
- Runs draft; they never send, post or change anything others see. Three independent layers enforce it
  (`claude-policy.md`, `--disallowedTools`, the hook). Never rely on fewer, and the hook **fails closed**.
- Slack and Jira/Confluence writes need the user's approval for that exact call: used once, only in the run the approval
  started (`DUET_APPROVAL_ID`), and never left usable after that run.
- Only the app (UI token) may approve, delete or change settings. Never hand the token to a run, whether in its
  environment, a prompt, a file or an API response. New routes are UI-only; add one to `RUN_API` only if a prompt tells
  Claude to call it.
- Who wrote something comes from the caller (`ui`), never from the request body.
- The server listens on `127.0.0.1` only. It refuses unexpected `Host`s, cross-site API calls and non-JSON writes.

**The user's files**
- `data/` is the user's real, personal data, edited by hand too. Never commit it, and never run tests against it.
- Formats don't change (see "Storage" in the README, and the comment at the top of each `server.js` section). Old files
  must keep working: read missing fields with a default.
- Frontmatter is flat `key: value` text, not YAML: one line per key, newlines become spaces, empty values are dropped.
- Write with `writeAtomic` (temp file + rename). Change `task.md` through `writeTaskMeta`, which keeps fields it doesn't know.
- Keep user-supplied paths inside their folder (as `safeArtifactPath` does). Deleted TODOs go to `data/trash/`, and
  their numbers are never reused.
- The plan and question line formats (`PLAN_FORMAT`, `STEP_RE`, `parseQuestions`) are shared by prompts, server and UI.

**Runs**
- One `claude` process per TODO at a time; the rest queue. A failed run's session id is never saved.
- `--disallowedTools` stays the last argument: it's variadic and swallows whatever follows.
- Prompts are code: changing the wording changes behaviour, so treat it like a logic change.

**How it's built**
- **Zero runtime dependencies** and **no build step**: Node built-ins and browser JS only, no `.ts` source, no framework.
  Dev dependencies are fine.
- `npm run typecheck` checks every JS file outside `public/`, except those starting with `// @ts-nocheck` (type errors
  from before). Don't add that line to get green; remove it when you fix a file.
- In the UI, text from files, the API or Claude goes through `esc()` or `md()` before it reaches `innerHTML`.
- Comments say *why*. Commit messages say what changes for the user.

## Protected paths

A PR touching any of these gets the `needs-human-security-review` label, and a human merges it:
- `hooks/**` and `claude-policy.md`
- **the request guard** in `server.js`: the "who may call the API" section (`guard`, `isUi`, `RUN_API`, `UI_TOKEN`), and
  the token's handling in `electron/main.js` and `index.html`
- **approvals**: the "approvals" sections of `server.js` and `index.html`
- **what puts the policy into a run**: `HOOK_SETTINGS`, `learnBlocked`, `childEnv`, and the arguments built in `invokeClaude`
- their tests: `test/hook.test.js`, `test/policy.test.js`, `test/api-security.test.js`

## Playbook

Work comes from the [workstream issues](https://github.com/trentonTrama/duet-lite/issues) (`ws:A`–`ws:G`).

**Pick**
1. Take the first unchecked item whose dependencies are met and that has no open PR. Comment `Taking: <item>` with your
   branch name, `ws-<letter>/<short-slug>`.
2. `server.js`, `public/index.html` and `postman/specs/duet-lite-api.yaml` may each have **one open PR**. Check the
   `touches:*` labels first; if your file is taken, pick another item.

**Cut it small**

3. One item is at most one PR. If it's over about 400 changed lines (not counting pure moves, generated files and
   fixtures) or mixes concerns, add sub-items under it in the issue and do only the first.
4. A PR that moves code changes nothing else. Check with `git diff --color-moved`.
5. API changes are contract first: the spec and its Postman tests, then the code (plan §6).

**Every PR**

6. Run every check that exists and make it green: `npm test`, `npm run typecheck`, and lint, Postman and UI smoke as they land.
   Never skip, delete or weaken a test. If one has to change, say why in the PR and add `needs-human`.
7. The description links the issue and item, and says what changed, how you checked it (commands, screenshots), and
   which docs you updated. Labels: `ws:<letter>`, `touches:*`, and `needs-human-security-review` for protected paths.
8. Don't merge or push to `main`. After a human merges, tick the item in the issue.

**Keep docs true:** a change to behaviour, routes or env vars updates the README, and one that makes this file wrong
updates this file.

**Stop and ask** (comment on the issue, add `needs-human`) if:
- a refactor would change what the user sees;
- the spec and today's behaviour disagree and it isn't clear which is right (describe what it does today);
- a dependency isn't met;
- you need a secret.

# duet-lite maintainability plan

Status: **draft for review** · Scope: whole repo at `e11863d` · Security findings S1–S3 are **fixed** (see §3) · Goal: make duet-lite safe and cheap to maintain
when most changes are made by coding agents.

## 1. Where we are

| Area | Today | Size |
|---|---|---|
| Server | `server.js`: storage, projects, meetings, tasks, runner, approvals, schedules, actions, memory, HTTP router, all in one file | 2,816 lines / 163 KB |
| UI | `public/index.html`: CSS + all client JS inline, string-built HTML via `innerHTML` | 3,111 lines / 235 KB |
| Policy | `hooks/policy.js`, `hooks/drafts-only.js`, `claude-policy.md` | ~120 lines + prose |
| Shell | `electron/main.js` (imports `server.js` in-process) | 267 lines |
| Libs | `lib/cron.js` | 96 lines |
| Tests / lint / CI | none | — |
| Agent docs | none (`CLAUDE.md` missing); README is a 30 KB user guide | — |

History: 26 commits, nearly every one touches both `server.js` and `index.html`. Each feature adds ~100–500 lines
to the two monoliths.

**What's good and worth keeping**
- Zero runtime dependencies, no build step, plain-file storage the user can read and edit.
- Clear in-code comments explaining *why*. Behaviour-first commit messages.
- Defence in depth for outbound actions (policy prompt + `--disallowedTools` + fail-closed hook).
- `DUET_CLAUDE_BIN` is already configurable, which makes a fake `claude` for tests easy.

## 2. Why this is hard for agents to maintain

1. **No safety net.** No tests, no CI. An agent can't tell if a change broke the thread splitter, the plan
   parser, or the drafts-only guard. Regressions surface only when a human uses the app.
2. **Context cost.** Any change means loading parts of a 163 KB and a 235 KB file. Agents read excerpts, miss
   coupled code (e.g. `isClosed` and `STATUSES` are defined on both sides), and edits collide.
3. **Implicit contracts.** File formats (`task.md` frontmatter, comment files, `approvals/*.json`,
   `events.json`), the local HTTP API (which Claude itself calls via `curl`), and the plan/question line
   formats are defined only by the code that reads them. No schemas, no versioning, no migrations.
4. **Prompts are code.** ~20 prompts are template literals spread through `server.js`. Prompt changes are
   behaviour changes, but they can't be reviewed, diffed or snapshot-tested on their own.
5. **Safety-critical code isn't marked.** Nothing tells an agent that `hooks/`, `claude-policy.md` and the
   approval flow need human review, or what invariants they hold.
6. **No way to run it headless.** No seed data or fake runner, so an agent can't start the app and check a
   change end to end without spending real Claude runs against real connectors.

## 3. Security findings (fixed)

These were real gaps, not style issues. All three are fixed, with tests in `test/api-security.test.js`, and
described under "who may call the API" in `server.js` and "Who can use the local API" in the README.
What's left is the per-run token (0.3b below).

**S1. Any website can drive duet-lite (CSRF / DNS rebinding).**
The server binds to `127.0.0.1` but checks neither `Origin` nor `Host`, and `readBody` parses JSON whatever the
`Content-Type`. A page the user visits can send a `no-cors` `text/plain` POST to
`http://localhost:4317/api/tasks` with `{"title": "...", "claude": true}`. That creates a TODO that Claude
runs with `--permission-mode auto`, the user's connectors and `--chrome`. DNS rebinding also lets a site read
all data via GET.

**S2. Claude can approve its own Slack/Jira posts.**
The hook tells Claude the pending approval id, and Claude runs with Bash and is told to use the local API.
`POST /api/tasks/:id/approvals/:aid {"decision":"approve"}` has no check that the caller is the human UI.
A prompt-injected run (e.g. from a Slack message or doc it read) could approve and send its own post. The
"your approval, every time" guarantee rests on the model choosing not to do this.

**S3. Comment author is caller-controlled.** `POST /comments` accepts `author`, so any caller can post as
`claude` (no run is queued) or as the user. Minor alone; worse combined with S1.

## 4. Target shape

Keep the philosophy: Node, no runtime deps, no build step, Markdown files on disk. Change the layout:

```
server/
  index.js            # start(), wires modules; server.js stays as a 3-line shim (Electron imports it)
  config.js           # every env var, defaults, one place; README table generated from it
  http/               # router table + auth/origin middleware; one routes file per domain
  store/              # frontmatter, writeAtomic, per-file locks, schemas, migrations
  domains/            # tasks, comments, threads, plan, questions, projects, meetings, schedules,
                      #   actions, memory, approvals, artifacts, links  (each < ~400 lines)
  runner/             # queue, invokeClaude, stream-json parser, prompt assembly
prompts/              # *.md templates with {{vars}}; loaded by runner; snapshot-tested
shared/               # code used by server and browser (statuses, plan/question parsers)
public/
  index.html          # markup only
  app.css
  js/                 # native ES modules per view (sidebar, thread, plan, calendar, memory, …)
hooks/                # unchanged location; protected
test/                 # node:test; fake-claude; fixtures; Playwright smoke
docs/                 # user guide (from README), architecture, data formats, local API
CLAUDE.md             # short agent guide: map, invariants, how to verify, protected paths
```

## 5. Workstreams and candidate issues

Size: S < ½ day, M ≈ 1–2 days, L > 2 days (agent-time). **Agent?** = can an agent do it unattended
with human review of the PR.

### WS0 · Security (P0)

| # | Issue | Done when | Size | Agent? |
|---|---|---|---|---|
| 0.1 | **Reject cross-origin and rebinding requests.** Check `Host` ∈ {`localhost:PORT`, `127.0.0.1:PORT`}; for non-GET, require `Content-Type: application/json` and, if present, a same-origin `Origin`. | ✅ Done. Also refuses `Sec-Fetch-Site: cross-site/same-site` on `/api`, which stops other sites triggering GETs with side effects. | S | Yes |
| 0.2 | **Human-only endpoints.** UI token generated per start, held in memory, handed only to the Electron window or printed as `?token=` in the terminal link (not put in the HTML, since a run could `curl` the page). Default deny: without it, only the five `RUN_API` calls are allowed. | ✅ Done. | M | Yes, human review |
| 0.3a | **Authorship from the caller.** Comment author, memory author (review queue and auto-save), and TODO `cwd`/`manual` come from who is calling, never the body. | ✅ Done (fixes S3). | S | Yes |
| 0.3b | **Scoped run token.** Each run gets `DUET_RUN_TOKEN` bound to its task, so the server knows *which* TODO made a call (attribution, per-task limits) instead of only "not the UI". | Calls without a valid run or UI token are refused. | M | Yes, human review |
| 0.4 | **Policy test suite.** Table tests for `verdict`/`approvable`/`canonical` across real tool names (Slack, Gmail, Atlassian, Linear, Calendar, Drive share, draft tools); hook tests (pending → approved → used, replay, mismatch, malformed input, fail-closed). | ✅ Done: `test/policy.test.js`, `test/hook.test.js`. | S | Yes |

### WS1 · Safety net (P1, unblocks everything after)

| # | Issue | Done when | Size | Agent? |
|---|---|---|---|---|
| 1.1 | **`CLAUDE.md`.** One page: module map, run commands, how to verify, invariants (drafts-only, approvals, file formats are user data, zero runtime deps, no build step), protected paths, commit style. | Exists and stays under ~150 lines. | S | Yes |
| 1.2 | **Test harness.** *Started: `npm test`, `test/fixtures/fake-claude.mjs` (one canned run). Remaining: scripted scenarios.* `npm test` = `node --test`. `test/fake-claude.mjs` emits scripted stream-json (init, tool_use, text, result, errors, auth failure) chosen by prompt markers. Temp `DUET_DATA` per test. | `npm test` runs offline in < 30 s. | M | Yes |
| 1.3 | **Characterization tests** for pure logic before moving it: `parseDoc`/`serializeDoc`, `splitThreads`, `threadRoot`, `parseQuestions`, `answerQuestion` line edits, `planStep` ticks, `matchRecording`, `sameTodo`, `slugify`, `suggestKey`, `lib/cron.js`, client `md()`. | Each has fixtures from real-looking data. | M | Yes |
| 1.4 | **API tests** with fake-claude: create TODO → run → comment written → plan sync queued; stop; compact; fresh start; approvals flow; delete. | Covers every route at least once. | M | Yes |
| 1.5 | **CI.** GitHub Actions on PR: `node --check` all files, `npm test`, Playwright smoke (1.6). | Required check on `main`. | S | Yes |
| 1.6 | **Seed data + UI smoke.** `npm run dev:seed` builds a fixture `DUET_DATA` (tasks with plans, threads, questions, a project, a meeting, memories). Playwright loads each main view, checks no console errors, saves screenshots as CI artifacts. | Agents can verify UI changes headlessly. | M | Yes |
| 1.7 | **Lint/format.** ESLint (flat config, devDep only) with a small rule set (`no-undef`, `no-unused-vars`, `eqeqeq`, `no-shadow`) plus Prettier or `--max-len` relaxed. Run once repo-wide in its own PR. | CI enforces. | S | Yes |

### WS2 · Structure (P2, mechanical, behaviour-preserving)

Do one domain per PR, moving code without changing it, with tests from WS1 green before and after.

| # | Issue | Done when | Size | Agent? |
|---|---|---|---|---|
| 2.1 | **`config.js`.** All env vars and paths in one module; README config table generated or checked by a test. | No `process.env` outside `config.js`. | S | Yes |
| 2.2 | **Store layer.** Move frontmatter, `writeAtomic`, JSON helpers; add a per-file async lock used by `writeTaskMeta`, approvals and `learnBlocked` (currently a non-atomic `writeFileSync`). | Concurrent PATCH + run-finish test doesn't lose fields. | M | Yes |
| 2.3 | **Router table.** Replace the 200-line `if` chain with `[method, pattern, handler]` entries per domain; central error handler and middleware slot for WS0. | Route list printable via `npm run routes`. | M | Yes |
| 2.4 | **Split domains** out of `server.js` (tasks, comments/threads, plan/questions, projects, meetings, schedules, actions, memory, approvals, artifacts/links). One PR each. | `server.js` is a shim; no module > ~500 lines. | L (10 × S/M) | Yes |
| 2.5 | **Runner module.** Isolate queue, `invokeClaude`, stream-json parsing (pure, testable), arg building, `childEnv`. | Arg list snapshot-tested per job kind. | M | Yes |
| 2.6 | **Shared module.** `shared/status.js`, plan/question parsers used by both server and browser (served at `/shared/*`). | No duplicated constants between `server/` and `public/`. | S | Yes |
| 2.7 | **Split the UI.** Move CSS to `app.css`, JS into native ES modules per view. No framework, no bundler. | `index.html` < 300 lines; smoke test green. | L | Yes |

### WS3 · Contracts (P2)

| # | Issue | Done when | Size | Agent? |
|---|---|---|---|---|
| 3.1 | **Prompts as files.** Move every prompt to `prompts/*.md` with `{{var}}` slots and a tiny renderer. Snapshot tests render each with fixtures. | Prompt edits show as Markdown diffs; snapshots reviewed in PRs. | M | Yes |
| 3.2 | **Data format docs + validation.** `docs/data-formats.md` for every file; light validators on read (warn, don't crash); `data/VERSION` with a migration runner for future changes. | Malformed file → logged and skipped, covered by tests. | M | Yes |
| 3.3 | **Local API doc + `duet` CLI for runs.** Document the routes Claude uses; ship `bin/duet` (`duet todo add`, `duet memory save`, `duet link`) that reads `DUET_RUN_TOKEN`/port from env. Prompts reference the CLI instead of inline `curl`. | Prompts carry no `curl` lines; CLI has tests. | M | Yes |

### WS4 · Operability (P3)

| # | Issue | Done when | Size | Agent? |
|---|---|---|---|---|
| 4.1 | **Per-run logs.** Save each run's args (minus prompt bodies if large), exit code, stderr tail and stream-json to `data/tasks/<t>/runs/<ts>.jsonl`, with retention. | "Why did this run fail?" answerable from files. | S | Yes |
| 4.2 | **Health/version endpoint.** `/api/health`: version, git sha, data version, claude bin found, MCP status of last run. Electron warns when the packaged server is older than the repo (README's "rebuild after pulling" footgun). | Stale `.app` shows a banner. | S | Yes |
| 4.3 | **List performance.** `listTasks` reads every task (and their comments for some views) on each request, and every file change triggers a full UI refresh. Add an mtime-keyed in-memory cache. Do only when measured slow (> 500 tasks). | Benchmark in tests. | M | Later |
| 4.4 | **Graceful shutdown.** Stop child `claude` processes and flush writes on SIGTERM / app quit. | No orphaned `claude` processes after quit. | S | Yes |

### WS5 · Process for agent maintenance (P1, cheap)

| # | Issue | Done when | Size | Agent? |
|---|---|---|---|---|
| 5.1 | **Protected paths.** `hooks/**`, `claude-policy.md`, `server/http/auth*`, approval code: CI job labels PRs touching them `needs-human-security-review`; CODEOWNERS on the repo. | Label appears automatically. | S | Yes |
| 5.2 | **Issue + PR templates.** Issue: problem, acceptance criteria, files likely touched, out of scope. PR: what changed, how verified (tests, screenshots), user-visible doc updated? | Templates in `.github/`. | S | Yes |
| 5.3 | **Labels.** `agent-ready`, `needs-human`, `security`, `ws:0`–`ws:5`, `size:S/M/L`. | Created; plan issues use them. | S | Yes |
| 5.4 | **Docs split.** README → short intro + quick start. User guide → `docs/guide/*.md` by feature. Architecture → `docs/architecture.md`. A test fails if a feature PR changes routes or env vars without touching docs. | README < 150 lines. | M | Yes |

## 6. Sequencing

```
WS0 (0.4 → 0.1 → 0.2 → 0.3)      ← first, small, high value
WS1.1, WS5.1–5.3                   ← same week, cheap
WS1.2 → 1.3 → 1.4 → 1.5 → 1.6/1.7   ← safety net before any refactor
WS2.1 → 2.2 → 2.3 → 2.5 → 2.4 (per domain) → 2.6 → 2.7
WS3 (after 2.5 for 3.1; after 0.3 for 3.3)
WS4, WS5.4                         ← any time after WS1
```

Rules for the refactor PRs:
- One concern per PR, behaviour-preserving, no feature work mixed in.
- Tests and smoke screenshots green before and after; diffs reviewed as moves (`git diff --color-moved`).
- Freeze features in a module while it's being split, or rebase cost explodes.

## 7. Non-goals

- No framework (React etc.), bundler, TypeScript migration or database. JSDoc types + `// @ts-check` can be
  added per module later if useful.
- No change to the on-disk formats beyond adding a version file and validation.
- No change to user-facing behaviour, except the security fixes in WS0.

## 8. Open questions for review

1. **S2 fix depth.** The UI token stops runs from approving through the API. A run that deliberately went
   looking for the token (e.g. in the browser's localStorage files on disk) could still find it: a same-user
   process can't be fully fenced off over HTTP. Do we also want a native confirm dialog in Electron for
   approvals, which a child process can't trigger?
2. **Browser mode.** Keep `npm run server` + browser as a supported mode? It shapes how the UI token is
   delivered (injected into HTML vs Electron preload).
3. **Typing.** Worth adding `// @ts-check` + JSDoc as part of WS2, or later?
4. **Refactor freeze.** OK to pause feature work during WS2.4 / WS2.7 (est. a week of agent PRs)?
5. **Issue granularity.** One issue per row above (~30 issues), or one per workstream with checklists?

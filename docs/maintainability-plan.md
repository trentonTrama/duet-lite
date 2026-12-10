# duet-lite maintainability plan

Status: **reviewed 2026-12-10, ready to turn into issues** · Scope: whole repo at `e11863d` · Security findings S1–S3
are **fixed** (§3) · Goal: make duet-lite safe and cheap to maintain when most changes are made by coding agents.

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
What's left is the per-run token (issue F).

**Accepted risk (review decision):** the UI token stops runs from approving through the API. A run that deliberately
went looking for the token on disk (e.g. the browser's localStorage files) could still find it; a same-user process
can't be fully fenced off over HTTP. We accept this and won't add a native confirm dialog.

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

## 4. Review decisions (2026-12-10)

| Question | Decision |
|---|---|
| S2 fix depth | The UI token is enough. Residual risk accepted (§3). |
| Browser mode | Stays supported. The printed `?token=` link stays; UI smoke tests run in browser mode. |
| Typing | Yes, for stability: `// @ts-check` + JSDoc checked by `tsc --noEmit`, API types generated from the contract. No `.ts` source, no build step. |
| Refactor freeze | OK during the server and UI splits (issues D, E). |
| Issue granularity | One issue per workstream with an ordered checklist. Agents work items independently and cut small PRs (§9). |
| Postman cloud | **Local only.** No workspace sync, no `workspace push`, no Postman API key in CI. |
| Spec format | YAML, as long as a person can open it in the Postman app and change it in the spec editor (checked in the B spike). The server reads a JSON file generated from it. |
| Old API tests | Delete `test/api-security.test.js` once the `security` collection covers every case. |
| Strictness | `strict` type-checking for all code, eventually. |
| API design | **Contract first.** An OpenAPI spec in a Postman Native Git folder is the source of truth. Postman collections hold examples and tests, run by the Postman CLI. The server is then made to follow the contract (§6). |

## 5. Target shape

Keep the philosophy: Node, no runtime deps, no build step, Markdown files on disk. Postman, TypeScript and ESLint
are dev/CI tools only.

```
server/
  index.js              # start(), wires modules; server.js stays as a shim (Electron imports it)
  config.js             # every env var and default in one place
  contract.gen.json     # GENERATED from the spec: route table, caller rules, request schemas
  http/                 # router built from the contract, guard (Host/Origin/token), errors
  store/                # frontmatter, writeAtomic, per-file locks, validators, migrations
  domains/              # tasks, comments, threads, plan, questions, projects, meetings, schedules,
                        #   actions, memory, approvals, artifacts, links  (each < ~500 lines)
  runner/               # queue, invokeClaude, stream-json parser, prompt assembly
prompts/                # *.md templates with {{vars}}; snapshot-tested
shared/                 # used by server and browser: statuses, plan/question parsers
public/                 # index.html (markup), app.css, js/ (native ES modules per view)
postman/                # Postman Native Git folder: the API's source of truth
  specs/duet-lite-api.yaml    # OpenAPI 3.1: every route, schemas, examples, x-duet-caller: ui | run
  collections/                # duet-lite-api (one folder per tag), security, run-api
  environments/local.yaml     # baseUrl, uiToken (filled in at run time; never a real secret)
.postman/               # only what the Postman app needs to open the folder locally; no cloud binding
.spectral.yaml          # house rules for the spec, checked by `postman spec lint`
types/api.d.ts          # GENERATED from the spec, for JSDoc types
hooks/                  # unchanged location; protected
test/                   # node:test unit tests, fake-claude, seed data, Playwright smoke
docs/                   # user guide, architecture, data formats, postman.md
CLAUDE.md               # agent guide: map, commands, invariants, protected paths, playbook (§9)
```

**Where tests live**

| Kind | Tool | Covers |
|---|---|---|
| Unit | `node:test` | Parsers, policy, hook, cron, prompt rendering, runner with fake `claude` |
| API | Postman collections + Postman CLI runner | Every HTTP operation: status, schema, examples, security rules (S1–S3), the run API |
| UI | Playwright (browser mode) | Each main view loads with seed data, no console errors, screenshots |

## 6. Contract-first API

1. **Describe today's API.** Write the OpenAPI spec from current behaviour, including errors
   (400/403/404/409/413/415). Every operation has an `operationId`, a tag, `x-duet-caller: ui | run`, request and
   response schemas, and an example. `.spectral.yaml` enforces this, and limits schemas to the JSON Schema subset
   our validator supports.
2. **Prove it.** For each tag, a collection folder with saved examples and tests (status, `jsonSchema` against the
   spec's components, key fields), run against the current server until green. Port
   `test/api-security.test.js` into a `security` collection, and add a `run-api` collection with exactly the calls
   Claude's prompts make, sent without the token.
3. **Apply it.** `npm run contract` generates `server/contract.gen.json` and `types/api.d.ts` from the spec, and
   CI fails if they're stale.
   - The router registers handlers by `operationId`. A handler without an operation, or an operation without a
     handler, fails at startup and in tests.
   - The run-API allowlist comes from `x-duet-caller: run`, replacing the hand-kept `RUN_API`.
   - Request bodies are validated against the spec by a small in-repo validator, so there are still no runtime
     dependencies.
4. **From then on, every API change starts with the contract.** The spec and its Postman tests come first, in their
   own PR or as the first commit of a small one, and get reviewed as a design. The implementation follows. CI catches
   drift both ways.

**CI job (API):** start the server with fake `claude`, seed data and a fixed port, read the token from its
output, then:
`postman spec lint postman/specs/duet-lite-api.yaml` (with the Spectral ruleset),
`postman collection run postman/collections/<name>` with the `local` environment and the token passed in, JUnit report
as a CI artifact.

**To confirm in the spike (issue B, first item).** Postman's docs weren't reachable from the planning session, so
these come from search results:
- the exact Native Git layout and file formats (search says `postman/` holds collections, environments and specs as YAML, and `.postman/resources.yaml` holds the workspace binding);
- whether `postman collection run <local path>` works without `postman login` / `POSTMAN_API_KEY`;
- flag names for environment variables and reporters;
- whether the CLI can generate a collection from a spec, or we generate it in the app / through the Postman API and commit the result;
- that a person can open `postman/` in the Postman app **without syncing to the cloud** and edit the YAML spec in the
  spec editor, and which `.postman/` files to commit or ignore (decision: local only, YAML spec);
- what `postman workspace prepare | lint` need locally (no `push`: local only).

## 7. Issues (one per workstream)

Each item is at most one PR; agents split bigger ones (§9). "Depends on" is per item where it matters.

### A · Foundations and guardrails
*Goal: an agent can check any change offline. Lane 1 (start now).*
- [ ] `CLAUDE.md`: module map, commands, invariants (drafts-only, approvals, user data formats, zero runtime deps, no build step), protected paths, the playbook (§9)
- [ ] `.github/` issue and PR templates; labels: `agent-ready`, `needs-human`, `security`, `ws:A`–`ws:G`, `size:S/M/L`, `touches:server.js`, `touches:index.html`, `touches:spec`
- [ ] CODEOWNERS, plus a CI job that labels PRs touching protected paths (`hooks/**`, `claude-policy.md`, the request guard, approvals) `needs-human-security-review`
- [ ] CI workflow: `node --check`, `npm test`. Other issues add their jobs to it
- [ ] ESLint flat config (devDep) and one repo-wide autofix PR
- [ ] Fake `claude` scenarios: tool use, error, auth failure, compaction, slow run (for stop)
- [ ] Seed data: `npm run dev:seed` builds a fixture `DUET_DATA` (TODOs with plans, threads and open questions, a project, a meeting, memories, a pending approval)
- [ ] Characterization unit tests: `parseDoc`/`serializeDoc`, `splitThreads`, `threadRoot`, `parseQuestions`, answer and plan-step line edits, `matchRecording`, `sameTodo`, `slugify`, `suggestKey`, cron, client `md()`
- [ ] Runner tests with fake `claude`: queue, stop, compact, fresh start, plan sync queued, approved run
- [ ] Playwright smoke in browser mode: each main view, no console errors, screenshots as CI artifacts

*Done when* CI is a required check on `main` and runs in under 5 minutes.

### B · API contract and Postman
*Goal: the API is fully described and tested before the server is restructured. Lane 1, in parallel with A.
Touches only `postman/`, `.postman/`, `.spectral.yaml`, `docs/postman.md` and CI.*
- [ ] Spike (½ day): install the Postman CLI locally and in CI, settle the points in §6, write `docs/postman.md`. *Must show:* the YAML spec opens and saves in the Postman app's spec editor with no cloud sync, and collections run with no Postman login
- [ ] Native Git folder, `local` environment, and how to run it (in `docs/postman.md`)
- [ ] `.spectral.yaml` house rules (§6, step 1)
- [ ] Spec plus its collection folder, one tag per PR: tasks · comments and threads · plan and questions · artifacts and links · approvals · projects · meetings · schedules and cron · actions · memory · meta and events (SSE described, not run)
- [ ] `security` collection: every case from `test/api-security.test.js`, then delete that file
- [ ] `run-api` collection: exactly the calls in Claude's prompts, without the token
- [ ] CI job: spec lint and all collections against a server with fake `claude` and seed data *(depends on A: CI, seed data)*

*Done when* every route in `server.js` is in the spec, every operation has at least one passing request with a saved
example, and CI runs them.

### C · Typing
*Goal: type errors are caught in CI. Lane 1 for setup; the per-module work rides along with D and E.*
- [ ] `tsconfig.json` (`checkJs`, `noEmit`, not strict yet), `typescript` devDep, `npm run typecheck`, CI job
- [ ] `// @ts-check` + JSDoc on the files that are already small: `hooks/*`, `lib/cron.js`, `electron/*`
- [ ] Ratchet: a CI script lists files without `// @ts-check`, and the list may only shrink. Every module extracted in D/E gets it in the same PR
- [ ] Generate `types/api.d.ts` from the spec and use it in handlers *(depends on B; generation lands with D's "apply the contract")*
- [ ] Turn on `strict` directory by directory until it covers all code

### D · Server structure
*Goal: `server.js` becomes a shim over small modules that follow the contract. Lane 2: starts when A's tests and
B's collections are green. Feature freeze applies. Only one open PR may touch `server.js` at a time (`touches:server.js`).*
- [ ] `config.js`: every env var; a test checks the README table matches
- [ ] Prompts to `prompts/*.md` with a `{{var}}` renderer and snapshot tests
- [ ] `store/`: frontmatter, `writeAtomic`, JSON helpers, per-file async locks (concurrent PATCH and run-finish test). `blocked-tools.json` written atomically
- [ ] Apply the contract (§6, step 3): generator, router by `operationId`, run allowlist from the spec, request validation *(depends on B being done)*
- [ ] `runner/`: queue, `invokeClaude`, pure stream-json parser, argument building (snapshot per job kind), `childEnv`
- [ ] `domains/`, one PR each: tasks · comments/threads · plan/questions · projects · meetings · schedules · actions · memory · approvals · artifacts/links
- [ ] `shared/`: statuses, `isClosed`, plan and question parsers (coordinate with E)
- [ ] Stability: data files that don't parse are logged and skipped, never break a list (tests with corrupt fixtures)

*Done when* `server.js` is a shim, no module is over ~500 lines, and every module has `// @ts-check`.

### E · UI structure
*Goal: the UI is small modules an agent can read whole. Lane 2, in parallel with D. Touches `public/` (and `shared/`
with D). Only one open PR may touch `index.html` at a time.*
- [ ] CSS to `public/app.css`
- [ ] ES modules, one PR each: helpers (`md`, `api`, `esc`) · routing · sidebar · threads · plan and questions · artifacts and document comments · links · projects · memory · actions · schedules · calendar and agenda · voice · notifications · boot
- [ ] Use `shared/` once D adds it

*Done when* `index.html` is under 300 lines, the smoke test is green, and every module has `// @ts-check`.

### F · Data contracts and Claude's access
*Lane 3: after D's `store/` and `runner/` items.*
- [ ] `docs/data-formats.md` for every file on disk
- [ ] Validators on read (warn and skip), `data/VERSION`, migration runner
- [ ] `bin/duet` for runs (`todo add`, `note`, `link`, `memory save`/`fix`), built on the spec's run operations. Prompts use it instead of `curl`
- [ ] Per-run token: `DUET_RUN_TOKEN` bound to the run's TODO. Calls with neither a UI nor a run token are refused. Contract first: security scheme in the spec, then the code

### G · Operability and docs
*Lane 3, or earlier for items that don't touch `server.js`.*
- [ ] Per-run logs (args, exit code, stderr tail, stream-json) with retention
- [ ] `/api/health` (contract first): version, git sha, data version, `claude` found. Electron shows a banner when the packaged server is older than the repo
- [ ] Graceful shutdown: stop child `claude` processes, flush writes on SIGTERM and app quit
- [ ] Docs: README becomes a short intro and quick start. User guide in `docs/guide/*.md`; `docs/architecture.md`. CI flags PRs that change routes or env vars without touching docs
- [ ] Later, only once measured slow (> 500 TODOs): cache task lists by mtime

## 8. Lanes

```
Lane 1 (now)          A ─────────────┐
                      B (spec) ──────┼─► B (CI job, needs A)
                      C (setup) ─────┘
Lane 2 (A + B green)  D  serial on server.js ─────────►   C ratchet rides along
                      E  serial on index.html ─────────►
Lane 3                F (after D store/runner) · G
```

Up to three agents can work at once in lane 1 and two in lane 2 without touching the same files.

## 9. Agent playbook

This goes into `CLAUDE.md` (issue A) and every issue links to it.

**Picking work**
1. Take the first unchecked item whose dependencies are met and that has no open PR. Comment on the issue:
   `Taking: <item>` and your branch name (`ws-<letter>/<short-slug>`).
2. Hot files (`server.js`, `public/index.html`, `postman/specs/duet-lite-api.yaml`) may have only one open PR each.
   Check the `touches:*` labels first; if the file is taken, pick another item.

**Cutting it small**
3. One item is one PR at most. If it would be more than about 400 changed lines (not counting pure moves,
   generated files and fixtures) or mixes concerns, split it: add sub-items under it in the issue's checklist, then
   do the first one.
4. A PR that moves code changes nothing else. Review moves with `git diff --color-moved`.
5. API changes are contract first: spec and Postman tests, then implementation.

**Every PR**
6. Green: `npm test`, lint, typecheck, Postman run, UI smoke. Never skip, delete or weaken a test to get green. If a
   test has to change, say why in the PR and add `needs-human`.
7. The description links the issue and item and says what changed and how it was checked (commands, screenshots),
   and which docs were updated.
8. Protected paths get `needs-human-security-review`, and a human merges.
9. After merge, tick the item in the issue.

**Stop and ask** (comment on the issue, add `needs-human`) when a refactor item would change what the user sees, when
the spec and today's behaviour disagree and it isn't clear which is right (describe today's behaviour and flag
it), when a dependency isn't met, or when the work needs a secret.

## 10. Non-goals

- No framework, bundler, database, or `.ts` source files. Types come from JSDoc and generated `.d.ts` only.
- No runtime dependencies. Postman CLI, TypeScript, ESLint and Playwright are dev and CI only.
- No change to the on-disk formats beyond a version file and validation.
- No user-visible behaviour changes in refactor items.

## 11. Open questions

None. All resolved in review (§4).

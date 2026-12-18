# duet-lite: guide for coding agents

> **Working a TODO, meeting or schedule from inside duet-lite?** (Your system prompt says "in duet-lite".) This file is
> about changing duet-lite's own code. Unless that's the task, ignore it.

A local task tracker where each TODO is a Claude Code CLI session. [README.md](README.md) says what it does.

It replaced a proof of concept, which is gone from the code. Where a comment or an issue says "the old app", "as today" or
"today's", it means that one: its last version is commit `1aebdc1` (`git show 1aebdc1:server.js`). What's left to build is
in the open issues, under [Backend](https://github.com/trentonTrama/duet-lite/issues/13) and
[Frontend](https://github.com/trentonTrama/duet-lite/issues/14).

## Where things are

| Path | What's there |
|---|---|
| `postman/` | The API contract: spec, collection, mocks. How to run it: [docs/postman.md](docs/postman.md) |
| `docs/product/` | Product docs: what each user-facing area does and how to use it, as the user sees it |
| `docs/data-model.md` | What duet-lite keeps, and how it fits together. **Read it before any feature** |
| `packages/contract/` | Types, validators and API client **generated** from the spec. Never edit by hand |
| `packages/design-system/` | The frontend's look (Trenton Trama): tokens, Tailwind theme, how each API status looks. [docs/design-system.md](docs/design-system.md) |
| `apps/server/` | The backend: Fastify, Prisma, SQLite. `src/runner/` is the only part that starts `claude` |
| `apps/server/prompts/` | Everything Claude is told |
| `apps/server/hooks/`, `apps/server/prompts/policy/` | The drafts-only hook and policy. **Protected** |
| `apps/web/` | The frontend: React, runs in a browser |
| `apps/desktop/` | Electron wrapper around `apps/web` |
| `.claude/skills/clean-transcript/` | The skill a meeting's summary run reads to clean up a transcript |

The code is npm workspaces. `npm run check` fails if it breaks a rule below that a tool can catch.

## The user's data is real

The user works in duet-lite every day, in the packaged app. Its data is in
`~/Library/Application Support/duet-lite-desktop/data`.

- **To try something, use `npm run dev:desktop` or `npm run dev:web`.** They use throwaway data or the mock, and cost
  nothing. Never `npm start`, `npm run dev:desktop -- --live`, or a server with the real `claude`: they start real, billed
  runs.
- Never point anything at the packaged app's data folder, and never stop or replace the copy that's running.
- **Leave `data/` alone,** if there's one at the root of a checkout: it's the user's work from the old app. Nothing reads,
  writes or imports it, and the server refuses to use it. Never commit it.
- Ports: 4010 (mock), 4011 (mock events), 4320 (backend, the packaged app's too) and 5173 (frontend). If the user's app has
  4320, set `PORT`. The desktop app from source also needs the packaged one closed, since only one copy runs at a time: ask
  the user, or run Electron with its own `--user-data-dir`. The server refuses 4317, which a packaged copy of the old app may still use.

## Rules

Break one of these only if the issue says to.

**Nothing goes out without the user**
- Claude's runs draft; they never send, post or change anything others see. Three independent layers enforce it (the
  policy text, `--disallowedTools`, the hook). Never rely on fewer, and the hook **fails closed**.
- Slack and Jira/Confluence writes need the user's approval for that exact call: used once, only in the run the approval
  started, and never left usable after that run.
- Only the app may approve, delete or change settings. Its token never reaches a run, whether in its environment, a
  prompt, a file or an API response.
- Who wrote something comes from the caller's token, never from the request body.
- The server listens on `127.0.0.1` only. It refuses unexpected `Host`s, cross-site API calls and non-JSON writes.
- Keep user-supplied paths inside their folder.

**The contract comes first**
- The spec is the only place the API is defined. An API change is a small PR to the spec, before the code that needs it.
- The backend and frontend never invent an endpoint or a field.

**How it's built**
- TypeScript in strict mode, **version 6.0.x**: the code generator crashes on 7.
- `apps/web` and `apps/server` never import each other. Both may import `packages/contract`.
- The frontend looks like the design system in `packages/design-system`: no color, font, radius or shadow outside
  its tokens, one vermilion action per view, and statuses from its `states.ts`:
  [docs/design-system.md](docs/design-system.md).
- A source file stays under 400 lines, generated files excepted.
- A change the app should see goes out as a live event through `events.afterSave` (`apps/server/src/http/events.ts`):
  after it's saved, never before, and around the whole transaction.
- Prompts are code: changing the wording changes behavior, so treat it like a logic change.
- Comments say *why*. Commit messages say what changes for the user.

**Changing the database**
- Prisma Migrate is the only way the schema changes. Change the schema in `apps/server/prisma/schema/`, one file per
  area, run `npx prisma migrate dev --name <what-changed>` in `apps/server`, and commit the migration in the same PR.
- Never edit, delete or rename a migration that's on `main`: it may already have run on the user's database. Add a new
  one that fixes it.
- Never `prisma db push`, `prisma migrate reset` or hand-written SQL against a real data folder. The server applies
  migrations itself, with `prisma migrate deploy`, after backing up the database.
- `npm run db:check` fails if the schema changes the database without a migration, a migration on `main` changed, or the migrations
  don't build exactly the schema.

**It's public**
- Use invented names, meetings and messages in examples, tests and seeds. Never the user's own.
- Postman stays local: no cloud workspace, login or API key.

## Protected paths

A PR touching any of these gets the `needs-human-security-review` label, and a human merges it. CI adds the label by file
path (`.github/workflows/protected-paths.yml`); add it yourself if it misses one:
- the drafts-only hook and policy: `apps/server/hooks/**`, `apps/server/prompts/policy/**`, `apps/server/src/runner/policy.ts`
- who may call the API: the request guard and tokens
- approvals
- what puts the policy into a run
- the tests for any of these
- the process gates: `.github/workflows/pr-process.yml`, `tick-issue.yml`

## Process

Every change follows these. `pr-process.yml` checks what a tool can; the rest is on you.

1. **Every change has an issue.** No commit or PR without one that describes the change. If none fits, create one. If
   the requirements, scope or tasks change along the way, update the issue first. Branch names and commits refer to it.
2. **Review before the PR.** Run `/code-review` (and `/simplify`) on the diff and fix what it finds, before the PR is
   created. The PR says what the review found. CI can only see the checkbox, so tick it honestly.
3. **UI changes carry screenshots**, before and after, in the PR. Take them from `npm run dev:web` or the mock, with
   invented data only. A PR with no visible change ticks "No UI change".
4. **Docs follow the change.** Update, in the same PR, the technical docs (`docs/*.md`, `README.md`, this file) and the
   product docs in `docs/product/` that explain what you changed. The PR lists them, or says why none needed it.
5. **Merging ticks the issue.** The PR body has `Issue: #N` and `Item: <the checklist text>`; `tick-issue.yml` ticks
   that line when the PR merges. If it can't find exactly one match it comments instead: tick it by hand.
6. **Tests, spec first, protected paths and migrations** are covered under Rules and Playbook. A schema change also
   says so in the PR, with its migration.

## Playbook

1. **Pick** the first unchecked item in the issue whose dependencies are met and that has no open PR. Comment
   `Taking: <item>` with your branch name, such as `ws-backend/tasks`. No issue yet? See Process.
2. **Keep it small.** One item is at most one PR, of about 400 changed lines (not counting generated files and
   fixtures). Split a bigger one by adding sub-items to the issue.
3. **Check it:** `npm run check` must pass. Never skip, delete or weaken a test. If one has to change, say why in the PR
   and add `needs-human`.
4. **Review, then open the PR** (see Process). Link the issue and item. Say what changed and how you checked it, with screenshots for anything
   visible. Add the `ws:` label.
5. **Don't merge or push to `main`.** After a human merges, `tick-issue.yml` ticks the item in the issue; if it commented instead, tick it yourself.

**Keep docs true:** a change that makes this file or the docs wrong updates them too.

**Stop and ask** (comment on the issue, add `needs-human`) if the spec and the code disagree and it isn't clear which
is right, if a dependency isn't met, or if you need a secret.

## Commands

```bash
npm ci             # install
npm run check      # everything CI runs. Must pass before a PR
npm run format     # fix formatting
npm run mock       # the mock API, on 4010. Needs the Postman CLI: docs/postman.md
npm run dev:web    # the frontend on 5173, against the mock (started if it isn't running)
npm run dev:server # the backend, on 4320, with data in .dev-data/ (or DUET_DATA). Prints the app token. Runs the real `claude` unless DUET_CLAUDE_BIN is the fake one, apps/server/test/fixtures/fake-claude.mjs
npm run dev:desktop # the desktop app: Electron, Vite and the real backend on throwaway data, fake `claude`. PORT and WEB_PORT move it off 4320 and 5173
npm start          # the same with the real `claude` (billed runs) and data kept in .dev-data/ (or DUET_DATA). Never for trying something
npm run start:server # builds apps/web and serves it from the backend, as the desktop app runs it. Prints the link to open
npm run contract   # regenerate everything that comes from the API spec
npm test           # every test, on SQLite
npm run test:postgres # the server's database tests on Postgres, as CI runs them: see the `postgres` job in ci.yml
npm run test:e2e   # Playwright against the mock. First: npx -w @duet-lite/web playwright install chromium
npm run db:check   # the database schema and its migrations agree
npm run db:migrate # after changing the schema: makes a migration and applies it to .dev-data/ (or DUET_DATA)
npm run db:seed    # fills an empty .dev-data/ (or DUET_DATA) with the spec's examples. Development only
npm run package    # build the desktop app: dist/desktop/duet-lite-darwin-arm64/duet-lite.app. Its data is in ~/Library/Application Support/duet-lite-desktop/data (or DUET_DATA). Beside a running copy: DUET_PORT=4399 and --user-data-dir=<folder>
```

`npm run check` covers formatting, lint, types, imports between packages (`.dependency-cruiser.cjs`), unused code
(Knip), the API spec, the database migrations and all tests. CI also runs `npm run contract:test` and `npm run test:e2e`, which need the Postman CLI.

# duet-lite: guide for coding agents

> **Working a TODO, meeting or schedule from inside duet-lite?** (Your system prompt says "in duet-lite".) This file is
> about changing duet-lite's own code. Unless that's the task, ignore it.

A local task tracker where each TODO is a Claude Code CLI session. **It is being rebuilt from scratch**, in three issues:

1. [API contract and Postman mocks](https://github.com/trentonTrama/duet-lite/issues/12) (`ws:contract`). **Done.**
2. [Backend](https://github.com/trentonTrama/duet-lite/issues/13) (`ws:backend`). Fastify, Prisma, SQLite. Split into
   workstreams, its sub-issues [#34](https://github.com/trentonTrama/duet-lite/issues/34) to
   [#40](https://github.com/trentonTrama/duet-lite/issues/40). Work from those; #34 goes first.
3. [Frontend](https://github.com/trentonTrama/duet-lite/issues/14) (`ws:frontend`). React, wrapped in Electron. Split into
   workstreams, its sub-issues [#42](https://github.com/trentonTrama/duet-lite/issues/42) to
   [#49](https://github.com/trentonTrama/duet-lite/issues/49). Work from those; #42 goes first.

The **old app** still runs from the repo root and is what the user uses every day. [README.md](README.md) describes it,
and doubles as the feature list for the new one.

## Where things are

| Path | What's there |
|---|---|
| `postman/` | The API contract: spec, collection, mocks. How to run it: [docs/postman.md](docs/postman.md) |
| `docs/data-model.md` | What duet-lite keeps, and how it fits together. **Read it before any feature** |
| `packages/contract/` | Types, validators and API client **generated** from the spec. Never edit by hand |
| `packages/design-system/` | The new frontend's look (Trenton Trama): tokens, Tailwind theme, how each API status looks. [docs/design-system.md](docs/design-system.md) |
| `apps/server/` | New backend |
| `apps/web/` | New frontend, runs in a browser |
| `apps/desktop/` | Electron wrapper around `apps/web` |
| `server.js`, `public/`, `electron/`, `lib/`, `test/` | **The old app.** Leave it alone, except to fix a bug the user asks about |
| `hooks/`, `claude-policy.md` | The old app's safety rules. **Protected** |

The new code is npm workspaces. `npm run check` fails if it breaks a rule below that a tool can catch.

## The old app's data is real

- **Never run `npm start` or `npm run server` to try something.** They use the user's personal data in `data/` and start
  real, billed Claude runs.
- Nothing new reads or writes `data/`: the new app starts with fresh data and imports nothing from the old one. Never
  commit it.
- Port 4317 belongs to the old app. The new one uses 4010 (mock), 4011 (mock events), 4320 (backend) and 5173 (frontend).

To look at the old app, use throwaway data and the fake CLI, then open the `?token=…` link it prints:

```bash
d=$(mktemp -d) && PORT=4399 DUET_DATA="$d" DUET_CWD="$d" DUET_CLAUDE_BIN="$PWD/test/fixtures/fake-claude.mjs" DUET_CHROME=0 DUET_PLAN_SYNC=0 npm run server
```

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
- The new frontend looks like the design system in `packages/design-system`: no color, font, radius or shadow outside
  its tokens, one vermilion action per view, and statuses from its `states.ts`. Where an issue says to match today's
  look, keep today's layout, wording and shortcuts and take the look from [docs/design-system.md](docs/design-system.md).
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
- the drafts-only hook and policy: `hooks/**`, `claude-policy.md`, `apps/server/hooks/**`
- who may call the API: the request guard and tokens
- approvals
- what puts the policy into a run
- the tests for any of these

## Playbook

1. **Pick** the first unchecked item in the issue whose dependencies are met and that has no open PR. Comment
   `Taking: <item>` with your branch name, such as `ws-backend/tasks`.
2. **Keep it small.** One item is at most one PR, of about 400 changed lines (not counting generated files and
   fixtures). Split a bigger one by adding sub-items to the issue.
3. **Check it:** `npm run check` must pass. Never skip, delete or weaken a test. If one has to change, say why in the PR
   and add `needs-human`.
4. **Open the PR.** Link the issue and item. Say what changed and how you checked it, with screenshots for anything
   visible. Add the `ws:` label.
5. **Don't merge or push to `main`.** After a human merges, tick the item in the issue.

**Keep docs true:** a change that makes this file or the docs wrong updates them too.

**Stop and ask** (comment on the issue, add `needs-human`) if the spec and the old app disagree and it isn't clear which
is right, if a dependency isn't met, or if you need a secret.

## Commands

```bash
npm ci             # install
npm run check      # everything CI runs. Must pass before a PR
npm run format     # fix formatting
npm run mock       # the mock API, on 4010. Needs the Postman CLI: docs/postman.md
npm run dev:web    # the new frontend on 5173, against the mock (started if it isn't running)
npm run dev:server # the new backend, on 4320, with data in .dev-data/ (or DUET_DATA). Prints the app token
npm run dev:desktop # the desktop app: Electron, Vite and the real backend on throwaway data, fake `claude`. PORT and WEB_PORT move it off 4320 and 5173
npm run dev:desktop -- --live # the same with the real `claude` (billed runs) and data kept in .dev-data/ (or DUET_DATA). Never for trying something
npm run start:server # builds apps/web and serves it from the backend, as the desktop app runs it. Prints the link to open
npm run contract   # regenerate everything that comes from the API spec
npm run test:new   # tests for the new code; `npm test` is the old app's
npm run test:postgres # the server's database tests on Postgres, as CI runs them: see the `postgres` job in ci.yml
npm run test:e2e   # Playwright against the mock. First: npx -w @duet-lite/web playwright install chromium
npm run db:check   # the database schema and its migrations agree
npm run db:migrate # after changing the schema: makes a migration and applies it to .dev-data/ (or DUET_DATA)
npm run db:seed    # fills an empty .dev-data/ (or DUET_DATA) with the spec's examples. Development only
npm run package    # build the old app's .app
npm run package:new # build the new desktop app: dist/desktop/duet-lite-darwin-arm64/duet-lite.app. Its data is in ~/Library/Application Support/duet-lite-desktop/data (or DUET_DATA). Beside a running copy: DUET_PORT=4399 and --user-data-dir=<folder>
```

`npm run check` covers formatting, lint, types, imports between packages (`.dependency-cruiser.cjs`), unused code
(Knip), the API spec, the database migrations and all tests. CI also runs `npm run contract:test` and `npm run test:e2e`, which need the Postman CLI. The old app's code is only type-checked and tested.

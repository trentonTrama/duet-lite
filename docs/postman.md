# The API contract

What the API is about, and how its resources fit together: [data-model.md](data-model.md).

The API is defined once, in [`postman/specs/duet-lite-api.yaml`](../postman/specs/duet-lite-api.yaml). Everything else is
generated from it: the Postman collection, the mock server, and the types and client the apps use. It all runs locally,
with no Postman login, API key or cloud workspace.

## Install

```bash
npm ci
```

```bash
npm install -g --ignore-scripts postman-cli@1.97.2
```

- Only the mock and the contract tests need the Postman CLI. It's about 480 MB, so don't add it to `package.json`.
- Keep `--ignore-scripts`. Without it, a global install adds a Postman note to your own `~/.claude/CLAUDE.md` and
  `~/.codex/AGENTS.md`.
- Don't run `postman init`, `login`, or anything that pushes: they sign in, set up a cloud workspace, or edit agent files.

## Use the mock

```bash
npm run mock
```

| Address | What |
|---|---|
| `http://localhost:4010` | The API |
| `http://localhost:4011/api/events` | Live events: a sample every 5 seconds |

- **It remembers changes** until you stop it, including in nested lists such as `/api/tasks/12/conversations`.
- **It's only a mock:** it doesn't work out counts, delete what belongs to something, or start agents. It only has
  messages for conversation 5, and plan steps for task 12.
- **Start it with `npm run mock`,** not from the Postman app, where nested lists don't change. Postman's mock can't start
  with data in them, so [mock-nesting.ts](../packages/contract/scripts/mock-nesting.ts) does it.
- **It enforces the contract:** a write needs a token (any value), and a bad request gets a 400.
- **To get an error,** send `x-mock-response-code: 404`.
- **To send an event:**

```bash
curl localhost:4011/send -d '{"type":"changed","change":"updated","resource":"task","id":12,"taskId":12,"meetingId":null,"conversationId":null}'
```

The mock answers only its own address, so a web page has to reach it through a proxy, such as Vite's.

## Change the API

1. **Edit the spec.** Follow [data-model.md](data-model.md), and reuse the example data: task 12 is the main one.
2. **Run** `npm run contract`. It updates everything generated.
3. **Run** `npm run check` and `npm run contract:test`.
4. **Commit all of it together**, in a PR of its own, before the code that uses it.

Don't edit what's generated (`postman/collections/`, `postman/mocks/`, `packages/contract/src/generated/`): the next
`npm run contract` overwrites it.

Each operation looks like this:

```yaml
/api/tasks/{taskId}:
  get:
    operationId: getTask
    tags: [tasks]
    summary: Read a task
    x-duet-caller: any
    security: []
    parameters: [{ $ref: "#/components/parameters/TaskId" }]
    responses:
      "200":
        description: The task
        content:
          application/json:
            schema: { $ref: "#/components/schemas/Task" }
            example: { id: 12 } # and the rest
      "404": { $ref: "#/components/responses/NotFound" }
```

`npm run check` enforces the rules. The ones that aren't obvious:

- **`x-duet-caller` and `security` must agree.** The pairs are in `packages/contract/test/rules.test.ts`. Letting Claude's
  runs call something new changes that test, and needs a security review.
- **Resources all work the same way:** `GET`, `POST`, `PATCH` and `DELETE` on `/api/things`, `/api/things/{thingId}` and `/api/parents/{parentId}/things`.
- **One success response each.** The mock serves only the first.
- **Every property in a response is required.** Use `null` for a missing value.
- **In a response, `default` and `readOnly` matter.** They're what the mock fills in for something new.
- **The examples tell one story.** `packages/contract/test/sample-data.test.ts` checks that they agree.

## Use it in code

| Import from | What | For |
|---|---|---|
| `@duet-lite/contract/react-query` | TanStack Query options | Frontend |
| `@duet-lite/contract` | A function for each call, and the types | Frontend |
| `@duet-lite/contract/client` | `client`, to set the address and token | Frontend |
| `@duet-lite/contract/fastify` | `RouteHandlers`, the type of every handler | Backend |
| `@duet-lite/contract/types` | The types alone | Backend |
| `@duet-lite/contract/zod` | Validators | Both |

## Test a real server

Use throwaway data: the requests create and delete things. `npm run dev:server` prints `APP_TOKEN` when it starts.
A run token only exists while a Claude run does, so until runs are built (#38) the `run` and `hook` requests get
`403`.

```bash
BASE_URL=http://localhost:4320 APP_TOKEN=<token> RUN_TOKEN=<token> npm run contract:test
```

## Files

```
postman/
  specs/duet-lite-api.yaml      # the contract. Edit this
  environments/                 # addresses and tokens for the collection
  collections/duet-lite-api/    # generated: requests, examples and tests
  mocks/duet-lite-api/          # generated: the mock server
  documents/                    # guides to read in Postman. Plain Markdown
  flows/                        # made in Postman. Edit them there
packages/contract/
  scripts/                      # what generates and runs it all
  src/generated/                # generated: types, validators, client
```

`postman/` is where Postman keeps its files in a Git repo. `.postman/` holds only its
link to a workspace, so it stays out of Git. See
[Postman's docs](https://learning.postman.com/docs/use/native-git/sync/).

## Open it in the Postman app

Optional, and the one part that needs a Postman account and a workspace. Checked in 12.23.2:

1. Sign in. Signed out, the app only sends requests.
2. In the workspace menu, choose **Create**. Set **Who can access** to *Only you and invited people* (it defaults to your
   whole team), and choose **From a local folder**.
3. Pick **the repo's own folder, not `postman/` inside it.** Postman looks for a folder named `postman` in the one you
   pick, so picking that one shows empty sections, and creates `postman/postman/`.
4. Click **Local Items**, the cube above the sidebar. It opens on **Local Files**, which is only a file browser.

You should see one item each under Collections, Environments, Documents, Specs, Mocks and Flows.

After editing the spec, save it and run `npm run contract`. Saving changes only the file. **Don't use Publish to Cloud**,
or the push icon in the footer: those copy it to Postman.

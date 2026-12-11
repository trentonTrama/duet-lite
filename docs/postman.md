# Postman in duet-lite

How the API contract is linted and tested, and what the spike for
[the first contract workstream](https://github.com/trentonTrama/duet-lite/issues/2) found. The command line is all local: no Postman
login, no API key, no cloud workspace.

Tested 2026-12-10 with Postman CLI 1.97.2 and Spectral 6.17.1, on macOS (arm64) and in GitHub Actions (Ubuntu,
[run](https://github.com/trentonTrama/duet-lite/actions/runs/48594429830)).

> The desktop app is optional, and the one part that needs a Postman account and a (empty) cloud workspace. See
> [Desktop app](#desktop-app).

## Install

```bash
npm install -g --ignore-scripts postman-cli@1.97.2 @stoplight/spectral-cli@6.17.1
```

- About 480 MB on disk for the Postman CLI; 12 seconds in CI. Don't add it to `package.json`.
- Keep `--ignore-scripts`. Without it, a global install adds a Postman note to your own `~/.claude/CLAUDE.md` and
  `~/.codex/AGENTS.md`. The CLI works without the script.
- Don't use `postman init`, `postman login`, `postman <folder>` or anything that pushes to a workspace: they sign
  in, set up a cloud workspace, or edit agent files.

## Run the collections

Use a throwaway server, **never your real one**: the requests create and delete data.

```bash
d=$(mktemp -d) && PORT=4391 DUET_DATA="$d" DUET_CWD="$d" DUET_CLAUDE_BIN="$PWD/test/fixtures/fake-claude.mjs" DUET_CHROME=0 DUET_PLAN_SYNC=0 DUET_MEETINGS_AUTO_SYNC=0 node server.js
```

Then, with the token from the `?token=` link it prints (the folder arrives with [issue 12](https://github.com/trentonTrama/duet-lite/issues/12)):

```bash
postman collection run postman/collections/duet-lite-api -e postman/environments/local.environment.yaml --env-var "uiToken=<token>" --no-report-events
```

- `-i <folder>` runs one folder, and the exit code is 1 if any test fails.
- Keep `--no-report-events`: by default the CLI sends run results to Postman.
- `--output <folder>` writes a summary and an executions file. The executions file holds full requests, **including the
  UI token**, so in CI upload only `*summary.yaml`.

## Lint

```bash
postman spec lint postman/specs/duet-lite-api.yaml --issueType syntax
```

```bash
spectral lint postman/specs/duet-lite-api.yaml --ruleset .spectral.yaml
```

```bash
postman collection lint postman/collections/duet-lite-api
```

`postman spec lint --ruleset` needs a Postman login, so the house rules run in Spectral itself.

## Files

```
postman/
  specs/duet-lite-api.yaml                     # OpenAPI 3.1
  environments/local.environment.yaml          # name, values: [{key, value, enabled}]; uiToken stays empty
  collections/<name>/
    .resources/definition.yaml                 # collection: name, variables
    <tag>/
      .resources/definition.yaml               # folder
      <request>.request.yaml                   # method, url, headers, body, scripts
      .resources/<request>.resources/examples/<example>.example.yaml
```

A request with a test:

```yaml
$kind: http-request
url: "{{baseUrl}}/api/tasks"
method: POST
headers:
  Content-Type: application/json
  X-Duet-Token: "{{uiToken}}"
body:
  type: json
  content: |-
    {"title": "A TODO", "claude": false}
scripts:
  - type: afterResponse
    language: text/javascript
    code: |-
      pm.test('201', () => pm.response.to.have.status(201));
order: 1000
```

`order` sets the run order within a folder. Requests can override `Host`, `Origin` and `Sec-Fetch-Site`, so those
cases from `test/api-security.test.js` can be ported.

## Start a tag's requests from the spec

Generate into a scratch folder, then copy the new tag's folder over and add tests:

```bash
postman spec generate collection <copy of the spec> --name duet-lite-api --folder-strategy Tags
```

Don't generate or sync into `postman/collections/`: both overwrite requests that have tests. Without `--force` they
refuse (exit 8), even when all you did was add an unrelated operation.

Both write `.postman/workflows.yaml`, which links the spec to the generated collection. We don't use it.

## What the spike settled

| Question | Answer |
|---|---|
| Native Git layout and formats | As in [Files](#files). `.postman/resources.yaml` binds a cloud workspace, so we have none. |
| Local runs without login or key | Yes, on macOS and Linux, even with internet access blocked. |
| Flags | `-e` environment, `--env-var key=value`, `--no-report-events`, `--output`. |
| JUnit report | **No.** YAML collections support only the `cli` reporter. Use the exit code, the log and `*summary.yaml`. |
| Spec lint with our rules | **Not signed out.** Spectral does it instead. |
| Collection from a spec | Yes, locally, but only as a starting point (above). |
| `workspace prepare` and `workspace lint` | Don't use: both fail without a cloud workspace. Use `collection lint`. |
| Desktop app, no cloud sync | Yes, signed in. It needs a cloud workspace, but nothing is copied into it ([below](#desktop-app)). |
| `.postman/` files to commit | None. The app writes `resources.yaml`, which points at your own workspace. |

## Desktop app

You can edit the spec in any editor. To use Postman's (checked in 12.23.2):

1. Sign in. Signed out, the app only sends requests.
2. In the workspace menu, choose **Create**. Set **Who can access** to *Only you and invited people* (it defaults to
   your whole team), choose **From a local folder**, and pick the repo.
3. Under **Specs**, open `duet-lite-api.yaml`, edit, and **Save**.

What we saw: a save changed only the edited line of the YAML on disk, and the workspace's cloud view listed no specs.
Files reach the cloud only through **Publish to Cloud** (or the push icon in the footer), so **don't use those**. The test
folder had no Git remote, which disables publishing. This repo has one, so there the buttons will work.

The app adds two files. Don't commit them:
- `.postman/resources.yaml`: your workspace's id
- `postman/globals/workspace.globals.yaml`: empty globals

# Start here

This is duet-lite's API, and a mock server that acts like it.

## Try it

1. In the repo, run `npm ci`, then `npm run mock`. It needs the Postman CLI: see `docs/postman.md`.
2. Choose the **local** environment, at the top right.
3. Open **Collections → duet-lite-api → tasks → listTasks**, and press **Send**.

## What's here

| Section | What |
|---|---|
| Collections | Every request, with examples and tests |
| Environments | `local`: the mock's address, and tokens for it |
| Specs | The definition everything else is generated from |
| Flows | `Check the mock`: is the mock running? |
| Mocks | The mock server. Start it with `npm run mock`, which also sends live events |

## Change it

Edit the spec, then run `npm run contract`. Don't edit the collection or mock: that command overwrites them.

What each resource is, and how they fit together: `docs/data-model.md`.

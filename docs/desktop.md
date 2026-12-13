# The desktop app in development

The desktop app (`apps/desktop`) is Electron around the new frontend. It starts the new backend itself, shows the web
app in a window, and stays in the menu bar so schedules keep running when the window is closed.

There are two ways to run it from the repo:

| Command | Claude | Data | For |
|---|---|---|---|
| `npm run dev:desktop` | The fake CLI: every run answers "Done (fake run)." and costs nothing | A throwaway folder, deleted when you quit | Trying a change |
| `npm run dev:desktop:live` | The real `claude`: runs are real and billed | `.dev-data/` (or `DUET_DATA`), kept between starts | Using the new app for real work |

Both use Vite for the page, so a change to `apps/web` shows at once. A change to `apps/server` or `apps/desktop` needs
a restart.

## Try a change

```bash
npm run dev:desktop
```

- Nothing you do reaches Claude: a TODO or conversation gets "Done (fake run)." back. That's on purpose.
- The terminal prints the throwaway folder. It's deleted when you quit, so each start is empty.

## Use it for real

```bash
npm run dev:desktop:live
```

The terminal prints `Live: real, billed Claude runs` and where the data is kept.

**Before the first start**
- `claude` must work in a new terminal window: installed, signed in, and on the `PATH` your login shell sets. The
  desktop app reads that `PATH`, not the one of the terminal you started it from.
- Decide where runs work. They start in this repo unless `DUET_CWD` says otherwise, and they run in `auto` permission
  mode, so they can edit files there. To keep them out of the code:

  ```bash
  DUET_CWD="$HOME" npm run dev:desktop:live
  ```

**What you get**
- TODOs, conversations, schedules and memory are kept in `.dev-data/`, which git ignores. Quit and start again, and
  they're still there. `npm run dev:server` uses the same folder, so it sees the same TODOs.
- The same safety rules as any other run: Claude drafts, and nothing is sent, posted or changed for others without
  your approval.
- Schedules only run while the app is open. Closing the window keeps it open in the menu bar; quitting stops them.

**What you don't get**
- Your TODOs from the old app. The new app never reads the old app's `data/` folder, and the backend refuses to start
  if `DUET_DATA` points inside it. Your everyday work stays in the old app until the importer
  ([#13](https://github.com/trentonTrama/duet-lite/issues/13)) exists.

**Start over**: quit the app, then delete `.dev-data/` (or your `DUET_DATA` folder). Everything in it is lost.

## Settings

Set these in the shell before the command.

| Variable | What it does | Default |
|---|---|---|
| `DUET_DATA` | Where live mode keeps its data. Ignored by `dev:desktop`, which always uses a throwaway folder | `.dev-data/` |
| `DUET_CWD` | Where live runs work. Ignored by `dev:desktop`, which runs in the throwaway folder | This repo |
| `PORT` | The backend's port | `4320` |
| `WEB_PORT` | Vite's port | `5173` |

Port 4317 is the old app's: the two can run side by side. `dev:server` also uses 4320, so stop it before starting the
desktop app, or move one with `PORT`.

## If something's wrong

- **"Done (fake run)." in live mode**: check the terminal says `Live`. If it doesn't, you started `dev:desktop`. If
  it does, your shell sets `DUET_CLAUDE_BIN`, which overrides the real `claude`: unset it.
- **"Something already answers on http://127.0.0.1:5173"**: another Vite holds the port. Stop it, or set `WEB_PORT`.
- **"The backend stopped as it started"**: the error under it says why. Often another backend already holds 4320:
  stop it, or set `PORT`.

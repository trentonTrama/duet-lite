// Apps opened from the Dock or Finder on macOS start with a bare PATH (/usr/bin:/bin…), so the
// backend wouldn't find `claude`, `node` or git. Borrow the login shell's PATH, as a terminal would.
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';

type Run = (shell: string, args: string[]) => string;

const runShell: Run = (shell, args) =>
  execFileSync(shell, args, {
    encoding: 'utf8',
    timeout: 8000,
    stdio: ['ignore', 'pipe', 'ignore'],
  });

/** The PATH the user's login shell has, with the usual install folders added if they exist. */
export function loginShellPath(
  env: Record<string, string | undefined> = process.env,
  run: Run = runShell,
  exists: (folder: string) => boolean = existsSync,
): string {
  let found = env.PATH ?? '';
  try {
    // Markers around it, since a login shell may print a greeting or other noise first.
    const out = run(env.SHELL || '/bin/zsh', ['-ilc', 'printf "__PATH__%s__PATH__" "$PATH"']);
    const match = /__PATH__(.*)__PATH__/.exec(out);
    if (match?.[1]) found = match[1];
  } catch {
    // A broken shell profile keeps the PATH we started with.
  }
  const parts = found.split(':').filter(Boolean);
  const extra = [path.join(homedir(), '.local', 'bin'), '/opt/homebrew/bin', '/usr/local/bin'];
  for (const folder of extra) if (!parts.includes(folder) && exists(folder)) parts.push(folder);
  return parts.join(':');
}

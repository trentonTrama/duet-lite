// The tokens that say who is calling. The app's is new every start and lives only in memory: it is never read
// from the environment or a file, since runs can read both. Each run gets its own, which stops working when the
// run ends.
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';

const newToken = () => randomBytes(24).toString('hex');
// Comparing hashes keeps the time a lookup takes unrelated to how much of a token was right.
const hash = (token: string) => createHash('sha256').update(token).digest();

export class Tokens {
  /** For the app only: the desktop window, or the link printed when the server starts. Never for a run. */
  readonly app = newToken();
  readonly #appHash = hash(this.app);
  readonly #runs = new Map<string, number>();

  isApp(token: string): boolean {
    return timingSafeEqual(hash(token), this.#appHash);
  }

  /** A token for one run, until `endRun`. */
  startRun(runId: number): string {
    const token = newToken();
    this.#runs.set(hash(token).toString('hex'), runId);
    return token;
  }

  endRun(runId: number): void {
    for (const [key, id] of this.#runs) if (id === runId) this.#runs.delete(key);
  }

  /** The run a token belongs to, while that run lasts. */
  runOf(token: string): number | undefined {
    return this.#runs.get(hash(token).toString('hex'));
  }
}

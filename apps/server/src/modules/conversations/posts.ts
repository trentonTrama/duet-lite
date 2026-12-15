// A conversation reads like a forum thread: an opening post, then replies, each with a title. What counts as a
// post, how an agent's gets its title, and what a list says about a thread without opening it.
import type { Database } from '../../db/database.ts';

/** What people and agents write. duet-lite's own `status` and `error` messages aren't posts. */
const POST_KINDS = ['message', 'note', 'wrap-up'];
const TITLE_LENGTH = 120;

/** A Markdown heading on the first line, with something under it. */
const HEADING = /^\s*#{1,6}[ \t]+(.+?)[ \t#]*\r?\n([\s\S]*\S[\s\S]*)$/;

/**
 * Agents are asked to start each message with a heading, which becomes its title. One that's too long to be a
 * title, or has a link the title would lose, stays in the body.
 */
export function titledPost(text: string): { title: string | null; body: string } {
  const [, heading = '', rest = ''] = HEADING.exec(text) ?? [];
  const title = heading.replace(/[*_`]+/g, '').trim();
  if (!title || title.length > TITLE_LENGTH || /\]\(|https?:/i.test(title)) {
    return { title: null, body: text };
  }
  return { title, body: rest.trim() };
}

/** A post as it was written, title and all, for an agent that reads it. */
export const wholePost = ({ title, body }: { title: string | null; body: string }) =>
  title === null ? body : `# ${title}\n\n${body}`;

export interface Posts {
  /** The opening post's text, if there is one. */
  opening: string | null;
  replyCount: number;
}

/** What each conversation's list row says about its posts, in two queries however many there are. */
export async function postsOf(
  db: Pick<Database, 'message'>,
  conversationIds: number[],
): Promise<Map<number, Posts>> {
  const counted = await db.message.groupBy({
    by: ['conversationId'],
    where: { conversationId: { in: conversationIds }, kind: { in: POST_KINDS } },
    // Ids go up as messages are written, so the lowest is the opening one.
    _min: { id: true },
    _count: { _all: true },
  });
  const openings = await db.message.findMany({
    where: { id: { in: counted.flatMap(({ _min }) => _min.id ?? []) } },
    select: { conversationId: true, body: true },
  });
  const bodies = new Map(openings.map(({ conversationId, body }) => [conversationId, body]));
  return new Map(
    counted.map(({ conversationId, _count }) => [
      conversationId,
      { opening: bodies.get(conversationId) ?? null, replyCount: _count._all - 1 },
    ]),
  );
}

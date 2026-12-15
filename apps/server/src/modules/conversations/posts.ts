// A conversation reads like a forum thread: an opening post, then replies. What counts as a post, and what a list
// says about a thread without opening it.
import type { Database } from '../../db/database.ts';

/** What people and agents write. duet-lite's own `status` and `error` messages aren't posts. */
const POST_KINDS = ['message', 'note', 'wrap-up'];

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

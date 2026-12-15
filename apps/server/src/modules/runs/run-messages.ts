// A message a run, or duet-lite for it, writes in a conversation: who wrote it comes from here, never from what
// Claude says.
import type { Run, ServerEvent } from '@duet-lite/contract/types';
import type { Database } from '../../db/database.ts';
import { changed, type Events } from '../../http/events.ts';
import { titledPost } from '../conversations/posts.ts';

/** As the run's agent, the user or duet-lite, in any conversation: a task's, a meeting's or one standing alone. */
export async function writeMessage(
  db: Database,
  events: Events,
  by: Run | 'user' | 'system',
  conversationId: number,
  kind: string,
  body: string,
) {
  const run = typeof by === 'string' ? null : by;
  const author = typeof by === 'string' ? by : 'agent';
  // Only what Claude wrote as a post: an error or a status is shown as it is.
  const post = run && kind === 'message' ? titledPost(body) : { title: null, body };
  const taskId = await db.conversation
    .findUnique({ where: { id: conversationId }, select: { taskId: true } })
    .then((found) => found?.taskId ?? null);
  await events.afterSave(
    () =>
      db.$transaction(async (tx) => {
        const now = new Date();
        const message = await tx.message.create({
          data: {
            conversationId,
            author,
            agentId: run?.agentId ?? null,
            runId: run?.id ?? null,
            kind,
            ...post,
            createdAt: now,
          },
        });
        // A thread Claude opens is named by its opening post, unless it has a name.
        if (post.title !== null && (await tx.message.count({ where: { conversationId } })) === 1) {
          await tx.conversation.updateMany({
            where: { id: conversationId, title: null },
            data: { title: post.title },
          });
        }
        await tx.conversation.update({
          where: { id: conversationId },
          // The user has read what they wrote.
          data: { lastMessageAt: now, ...(by === 'user' ? { lastReadAt: now } : {}) },
        });
        return message;
      }),
    (message): ServerEvent[] => [
      changed({
        change: 'created',
        resource: 'message',
        id: message.id,
        taskId,
        conversationId,
      }),
      changed({
        change: 'updated',
        resource: 'conversation',
        id: conversationId,
        taskId,
        conversationId,
      }),
    ],
  );
}

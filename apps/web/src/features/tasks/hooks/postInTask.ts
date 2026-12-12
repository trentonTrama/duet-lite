import { createMessage, createTaskConversation, listTaskConversations } from '@duet-lite/contract';
import { listTaskConversationsQueryKey } from '@duet-lite/contract/react-query';
import type { QueryClient } from '@tanstack/react-query';

/**
 * Tells Claude something about a TODO, in the conversation given, else in the TODO's first one still
 * in view (the first if all are archived), which is started if there's none yet. Claude answers it.
 */
export async function postInTask(
  client: QueryClient,
  taskId: number,
  body: string,
  conversationId: number | null = null,
) {
  const options = { throwOnError: true } as const;
  const path = { taskId };
  let target = conversationId;
  if (target === null) {
    const { data: all } = await listTaskConversations({ ...options, path });
    const shown = all.filter((c) => !c.isArchived);
    const pick = shown.length ? shown : all;
    target = pick.length ? Math.min(...pick.map((c) => c.id)) : null;
  }
  if (target === null) await createTaskConversation({ ...options, path, body: { body } });
  else await createMessage({ ...options, path: { conversationId: target }, body: { body } });
  void client.invalidateQueries({ queryKey: listTaskConversationsQueryKey({ path }) });
}

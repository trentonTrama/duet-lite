import type { Conversation } from '@duet-lite/contract/types';

// Claude names a conversation after it starts, so until then it has none.
export const conversationTitle = ({ title }: Pick<Conversation, 'title'>) =>
  title ?? 'Conversation';

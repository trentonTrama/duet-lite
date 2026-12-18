// What other parts of the app may use from conversations.
export { ConversationList } from './components/ConversationList.tsx';
export { ConversationsHome } from './components/ConversationsHome.tsx';
export { ConversationPage } from './components/ConversationPage.tsx';
/** A button that starts a conversation, about something if it's given tags. */
export { NewConversation } from './components/NewConversation.tsx';
/** @public For a TODO's and a meeting's conversations (#43, #47): the thread without a header. */
export { ConversationThread } from './components/ConversationThread.tsx';
/** @public A box to write in that isn't under a conversation yet, such as a TODO's new thread. */
export { MessageBox, type MessageKind } from './components/MessageBox.tsx';
/** @public Marks a conversation read once it's open. */
export { useMarkRead } from './hooks/useThread.ts';
/** A TODO's or a meeting's conversations as threads, read and answered in place. */
export { Threads } from './components/Threads.tsx';

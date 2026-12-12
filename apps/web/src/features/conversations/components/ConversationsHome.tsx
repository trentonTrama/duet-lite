import { Page } from '../../../app/Page.tsx';
import { NewConversation } from './NewConversation.tsx';

/** `#/conversations`, before one is picked: the list is in the sidebar. */
export function ConversationsHome() {
  return (
    <Page title="Conversations">
      <p className="mt-2 text-sm text-body">
        Chats with your agents. Pick one from the list to read it, or start one.
      </p>
      <div className="mt-4">
        <NewConversation variant="primary" />
      </div>
    </Page>
  );
}

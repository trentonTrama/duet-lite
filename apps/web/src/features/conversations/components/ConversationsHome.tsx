import { Page } from '../../../app/Page.tsx';

/** `#/conversations`, before one is picked: the list is in the sidebar. */
export function ConversationsHome() {
  return (
    <Page title="Conversations">
      <p className="mt-2 text-sm text-body">
        Chats with your agents. Pick one from the list to read it.
      </p>
    </Page>
  );
}

import type { Conversation } from '@duet-lite/contract/types';
import { useId, useState } from 'react';
import { Button, Dialog } from '../../../components/ui/index.ts';
import { useChangeAgents } from '../hooks/useStart.ts';
import { AgentPicker } from './AgentPicker.tsx';

/** Changes who's in a conversation, at any time. The user is always in it. */
export function ChangeAgents({ conversation }: { conversation: Conversation }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button
        size="sm"
        variant="ghost"
        onClick={() => {
          setOpen(true);
        }}
      >
        Change agents
      </Button>
      {open && (
        <AgentsDialog
          conversation={conversation}
          onClose={() => {
            setOpen(false);
          }}
        />
      )}
    </>
  );
}

function AgentsDialog({
  conversation,
  onClose,
}: {
  conversation: Conversation;
  onClose: () => void;
}) {
  const formId = useId();
  const [agentIds, setAgentIds] = useState(conversation.agentIds);
  const [noAgents, setNoAgents] = useState(false);
  const change = useChangeAgents(conversation.id);
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !change.isPending) onClose();
      }}
      title="Agents in this conversation"
      description="Mention one with @ to have it answer. Otherwise the first one does."
      footer={
        <>
          {change.isError && (
            <p role="alert" className="mr-auto text-sm text-danger-600">
              Couldn’t save it. Try again.
            </p>
          )}
          <Button variant="ghost" onClick={onClose} disabled={change.isPending}>
            Cancel
          </Button>
          <Button type="submit" form={formId} variant="primary" disabled={change.isPending}>
            Save
          </Button>
        </>
      }
    >
      <form
        id={formId}
        onSubmit={(event) => {
          event.preventDefault();
          if (agentIds.length === 0) {
            setNoAgents(true);
            return;
          }
          change.mutate(
            { path: { conversationId: conversation.id }, body: { agentIds } },
            { onSuccess: onClose },
          );
        }}
      >
        <AgentPicker
          chosen={agentIds}
          onChange={(ids) => {
            setAgentIds(ids);
            setNoAgents(false);
          }}
          error={noAgents ? 'Keep at least one agent.' : undefined}
        />
      </form>
    </Dialog>
  );
}

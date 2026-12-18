import type { ConversationTagInput } from '@duet-lite/contract/types';
import { useNavigate } from '@tanstack/react-router';
import { useId, useState } from 'react';
import { Button, Dialog, Field, Input, Textarea } from '../../../components/ui/index.ts';
import { useAgentList, useStartConversation } from '../hooks/useStart.ts';
import { AgentPicker } from './AgentPicker.tsx';

/**
 * Starts a conversation that stands alone: its agents, a title if the user has one, and the
 * first message, which the agents answer. It opens once it's started. Started from something it's
 * about, such as a person, it's tagged with it, so the agents can read it.
 */
export function NewConversation({
  variant = 'secondary',
  label = 'New conversation',
  tags,
  about,
}: {
  variant?: 'primary' | 'secondary';
  label?: string;
  tags?: ConversationTagInput[];
  /** What it's about, in the dialog's words, such as a person's name. */
  about?: string;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button
        size="sm"
        variant={variant}
        onClick={() => {
          setOpen(true);
        }}
      >
        {label}
      </Button>
      {open && (
        <StartDialog
          tags={tags}
          about={about}
          onClose={() => {
            setOpen(false);
          }}
        />
      )}
    </>
  );
}

function StartDialog({
  tags,
  about,
  onClose,
}: {
  tags: ConversationTagInput[] | undefined;
  about: string | undefined;
  onClose: () => void;
}) {
  const formId = useId();
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  // Claude is in it until the user says otherwise, as the API has it when none are chosen.
  const [picked, setPicked] = useState<number[] | null>(null);
  const agents = useAgentList();
  const agentIds =
    picked ?? (agents.data ?? []).filter(({ handle }) => handle === 'claude').map(({ id }) => id);
  const [noAgents, setNoAgents] = useState(false);
  const start = useStartConversation();
  const navigate = useNavigate();

  const submit = () => {
    if (agentIds.length === 0) {
      setNoAgents(true);
      return;
    }
    start.mutate(
      {
        body: {
          agentIds,
          ...(tags && { tags }),
          ...(title.trim() && { title: title.trim() }),
          ...(body.trim() && { body: body.trim() }),
        },
      },
      {
        onSuccess: ({ id }) => {
          onClose();
          void navigate({
            to: '/conversations/$conversationId',
            params: { conversationId: String(id) },
          });
        },
      },
    );
  };

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !start.isPending) onClose();
      }}
      title={about ? `A conversation about ${about}` : 'New conversation'}
      description={
        about
          ? `Its agents can read about ${about}: what they agreed to do and the meetings they were in.`
          : 'Choose who’s in it. If nobody is mentioned, the first agent answers.'
      }
      footer={
        <>
          {start.isError && (
            <p role="alert" className="mr-auto text-sm text-danger-600">
              Couldn’t start it. Try again.
            </p>
          )}
          <Button variant="ghost" onClick={onClose} disabled={start.isPending}>
            Cancel
          </Button>
          <Button type="submit" form={formId} variant="primary" disabled={start.isPending}>
            {start.isPending ? 'Starting…' : 'Start'}
          </Button>
        </>
      }
    >
      <form
        id={formId}
        className="flex flex-col gap-5"
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
      >
        <AgentPicker
          chosen={agentIds}
          onChange={(ids) => {
            setPicked(ids);
            setNoAgents(false);
          }}
          error={noAgents ? 'Choose at least one agent.' : undefined}
        />
        <Field label="Title" hint="Leave it empty and Claude names it.">
          <Input
            value={title}
            onChange={(event) => {
              setTitle(event.target.value);
            }}
          />
        </Field>
        <Field label="First message" hint="The agents answer it as soon as it starts.">
          <Textarea
            rows={4}
            value={body}
            onChange={(event) => {
              setBody(event.target.value);
            }}
          />
        </Field>
      </form>
    </Dialog>
  );
}

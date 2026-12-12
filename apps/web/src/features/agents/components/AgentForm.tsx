import type { Agent } from '@duet-lite/contract/types';
import { useId, useState } from 'react';
import { Button, Dialog, Field, Input, Textarea } from '../../../components/ui/index.ts';
import { errorCode, useAddAgent, useChangeAgent } from '../hooks/useAgents.ts';

// As the spec has it: a lowercase letter, then 1 to 29 letters, digits or dashes.
const handlePattern = /^[a-z][a-z0-9-]{1,29}$/;

/**
 * Adds an agent, or changes one. Its handle is what it's mentioned by. The form starts from the
 * agent as it was when opened, so a live update never overwrites what's being typed.
 */
export function AgentForm({ agent, onClose }: { agent?: Agent; onClose: () => void }) {
  const formId = useId();
  const [handle, setHandle] = useState(agent?.handle ?? '');
  const [name, setName] = useState(agent?.name ?? '');
  const [description, setDescription] = useState(agent?.description ?? '');
  const [instructions, setInstructions] = useState(agent?.instructions ?? '');
  const [tried, setTried] = useState(false);
  const add = useAddAgent();
  const change = useChangeAgent();
  const saving = agent ? change : add;

  const handleError = !handlePattern.test(handle)
    ? 'A lowercase letter, then 1 to 29 lowercase letters, digits or dashes.'
    : errorCode(saving.error) === 'conflict'
      ? 'Another agent has that handle.'
      : undefined;
  const nameError = name.trim() ? undefined : 'Give it a name.';

  const submit = () => {
    setTried(true);
    if (!handlePattern.test(handle) || nameError) return;
    const body = { handle, name: name.trim(), description, instructions };
    if (agent) change.mutate({ path: { agentId: agent.id }, body }, { onSuccess: onClose });
    else add.mutate({ body }, { onSuccess: onClose });
  };

  return (
    <Dialog
      open
      size="lg"
      onOpenChange={(open) => {
        if (!open && !saving.isPending) onClose();
      }}
      title={agent ? `Change ${agent.name}` : 'Add an agent'}
      description="Each agent is Claude with its own instructions. Mention it by its handle."
      footer={
        <>
          {saving.isError && errorCode(saving.error) !== 'conflict' && (
            <p role="alert" className="mr-auto text-sm text-danger-600">
              Couldn’t save it. Try again.
            </p>
          )}
          <Button variant="ghost" onClick={onClose} disabled={saving.isPending}>
            Cancel
          </Button>
          <Button type="submit" form={formId} variant="primary" disabled={saving.isPending}>
            {agent ? 'Save' : 'Add'}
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
        <Field label="Name" required error={tried ? nameError : undefined}>
          <Input
            value={name}
            onChange={(event) => {
              setName(event.target.value);
            }}
          />
        </Field>
        <Field
          label="Handle"
          required
          hint="Mention it as @handle."
          error={tried || saving.isError ? handleError : undefined}
        >
          <Input
            value={handle}
            onChange={(event) => {
              setHandle(event.target.value);
              saving.reset();
            }}
            className="font-mono"
          />
        </Field>
        <Field label="What it’s good at" hint="Shown when choosing who’s in a conversation.">
          <Input
            value={description}
            onChange={(event) => {
              setDescription(event.target.value);
            }}
          />
        </Field>
        <Field
          label="Instructions"
          hint="How it should work. Added to duet-lite’s own rules, which it can’t loosen."
        >
          <Textarea
            rows={6}
            value={instructions}
            onChange={(event) => {
              setInstructions(event.target.value);
            }}
          />
        </Field>
      </form>
    </Dialog>
  );
}

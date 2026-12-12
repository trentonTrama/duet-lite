import type { Agent } from '@duet-lite/contract/types';
import { MoreHorizontal } from 'lucide-react';
import { useState } from 'react';
import { Page } from '../../../app/Page.tsx';
import {
  Button,
  Card,
  Dialog,
  IconButton,
  Menu,
  MenuItem,
  Switch,
  useToast,
} from '../../../components/ui/index.ts';
import { errorCode, useAgents, useChangeAgent, useDeleteAgent } from '../hooks/useAgents.ts';
import { AgentForm } from './AgentForm.tsx';

/** `#/agents`: the AIs to talk to in conversations. Add, change, turn off or delete one. */
export function AgentsPage() {
  const agents = useAgents();
  const [adding, setAdding] = useState(false);
  return (
    <Page title="Agents">
      <div className="mt-2 mb-6 flex items-center justify-between gap-4">
        <p className="text-sm text-body">
          Each is Claude with its own name and instructions. Every agent follows the same safety
          rules.
        </p>
        <Button
          variant="primary"
          onClick={() => {
            setAdding(true);
          }}
        >
          Add an agent
        </Button>
      </div>
      {agents.isPending ? (
        <p className="text-sm text-muted">Loading agents…</p>
      ) : agents.isError ? (
        <div role="alert" className="flex items-center gap-3 text-sm text-danger-600">
          Couldn’t load the agents.
          <Button
            size="sm"
            onClick={() => {
              void agents.refetch();
            }}
          >
            Try again
          </Button>
        </div>
      ) : agents.data.length === 0 ? (
        <p className="text-sm text-muted">No agents yet.</p>
      ) : (
        <ul className="flex flex-col gap-3">
          {agents.data.map((agent) => (
            <AgentRow key={agent.id} agent={agent} />
          ))}
        </ul>
      )}
      {adding && (
        <AgentForm
          onClose={() => {
            setAdding(false);
          }}
        />
      )}
    </Page>
  );
}

function AgentRow({ agent }: { agent: Agent }) {
  const toast = useToast();
  const change = useChangeAgent();
  const [editing, setEditing] = useState(false);
  const [deleting, setDeleting] = useState(false);
  return (
    <li>
      <Card className="flex items-start gap-4">
        <span
          aria-hidden
          className="flex size-8 shrink-0 items-center justify-center rounded-sm bg-ink-900 text-sm font-medium text-paper-0"
        >
          {agent.name.charAt(0).toUpperCase()}
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="flex items-baseline gap-2 text-md">
            {agent.name}
            <span className="font-mono text-2xs text-muted">@{agent.handle}</span>
          </h2>
          {agent.description && <p className="mt-0.5 text-sm text-body">{agent.description}</p>}
        </div>
        <Switch
          label={`${agent.name} answers`}
          checked={agent.isEnabled}
          disabled={change.isPending}
          onChange={(event) => {
            change.mutate(
              { path: { agentId: agent.id }, body: { isEnabled: event.target.checked } },
              {
                onError: () => {
                  toast('Couldn’t change it. Try again.');
                },
              },
            );
          }}
        />
        <Menu
          align="end"
          trigger={(props) => (
            <IconButton {...props} size="sm" label={`More for ${agent.name}`}>
              <MoreHorizontal />
            </IconButton>
          )}
        >
          <MenuItem
            onSelect={() => {
              setEditing(true);
            }}
          >
            Change
          </MenuItem>
          <MenuItem
            tone="danger"
            onSelect={() => {
              setDeleting(true);
            }}
          >
            Delete
          </MenuItem>
        </Menu>
      </Card>
      {editing && (
        <AgentForm
          agent={agent}
          onClose={() => {
            setEditing(false);
          }}
        />
      )}
      {deleting && (
        <DeleteAgent
          agent={agent}
          onClose={() => {
            setDeleting(false);
          }}
        />
      )}
    </li>
  );
}

function DeleteAgent({ agent, onClose }: { agent: Agent; onClose: () => void }) {
  const remove = useDeleteAgent();
  // Claude, or one that has written messages, can't be deleted: the API says so with a conflict.
  const refused = errorCode(remove.error) === 'conflict';
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !remove.isPending) onClose();
      }}
      title={`Delete ${agent.name}?`}
      description="It leaves every conversation it’s in. This can’t be undone."
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={remove.isPending}>
            {refused ? 'Close' : 'Cancel'}
          </Button>
          {!refused && (
            <Button
              variant="danger"
              disabled={remove.isPending}
              onClick={() => {
                remove.mutate({ path: { agentId: agent.id } }, { onSuccess: onClose });
              }}
            >
              Delete
            </Button>
          )}
        </>
      }
    >
      {remove.isError && (
        <p role="alert" className="text-sm text-danger-600">
          {refused
            ? `${agent.name} can’t be deleted: it’s Claude, or it has written messages. Turn it off instead.`
            : 'Couldn’t delete it. Try again.'}
        </p>
      )}
    </Dialog>
  );
}

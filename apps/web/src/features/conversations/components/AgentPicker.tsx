import type { Agent } from '@duet-lite/contract/types';
import { useId } from 'react';
import { Checkbox } from '../../../components/ui/index.ts';
import { useAgentList } from '../hooks/useStart.ts';

/**
 * Which agents are in a conversation: one checkbox each, with what it's good at. Agents that are
 * off don't answer, so they're only offered while they're already chosen.
 */
export function AgentPicker({
  chosen,
  onChange,
  error,
}: {
  chosen: number[];
  onChange: (agentIds: number[]) => void;
  error?: string | undefined;
}) {
  const agents = useAgentList();
  const errorId = useId();
  const offered = (agents.data ?? []).filter(
    (agent: Agent) => agent.isEnabled || chosen.includes(agent.id),
  );
  return (
    <fieldset className="flex flex-col gap-2" aria-describedby={error ? errorId : undefined}>
      <legend className="mb-1 text-sm font-medium tracking-snug text-strong">Agents</legend>
      {agents.isPending && <p className="text-sm text-muted">Loading agents…</p>}
      {agents.isError && (
        <p className="text-sm text-danger-600">
          Couldn’t load the agents. Close this and try again.
        </p>
      )}
      {offered.map((agent) => (
        <Checkbox
          key={agent.id}
          label={
            <>
              {agent.name} <span className="font-mono text-2xs text-muted">@{agent.handle}</span>
              {!agent.isEnabled && (
                <span className="ml-1 font-mono text-2xs text-muted uppercase">off</span>
              )}
            </>
          }
          description={agent.description || undefined}
          checked={chosen.includes(agent.id)}
          onChange={(event) => {
            onChange(
              event.target.checked
                ? [...chosen, agent.id]
                : chosen.filter((agentId) => agentId !== agent.id),
            );
          }}
        />
      ))}
      {error && (
        <p id={errorId} role="alert" className="font-mono text-2xs tracking-wide text-danger-600">
          {error}
        </p>
      )}
    </fieldset>
  );
}

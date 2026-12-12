import { Button } from '../../../components/ui/index.ts';
import { useAgentsById, useRun, useStop } from '../hooks/useThread.ts';

/** While an agent answers: a recessed bar with what it's doing, and Stop. */
export function ActiveRun({ conversationId, runId }: { conversationId: number; runId: number }) {
  const run = useRun(runId);
  const agents = useAgentsById();
  const { stop, isStopping } = useStop(conversationId);
  if (!run.data || (run.data.status !== 'running' && run.data.status !== 'queued')) return null;
  const agent = agents.get(run.data.agentId);
  const who = agent ? agent.name : 'An agent';
  const doing =
    run.data.activity ?? (run.data.status === 'queued' ? 'is about to answer' : 'is answering');
  return (
    <div
      role="status"
      className="flex items-center gap-3 rounded-md bg-sunk px-3 py-2 text-sm text-body inset-shadow-press"
    >
      <span aria-hidden className="size-2 shrink-0 rounded-full bg-info-600" />
      <span className="min-w-0 flex-1 truncate">
        {run.data.activity ? `${who}: ${doing}` : `${who} ${doing}`}
      </span>
      <Button
        size="sm"
        disabled={isStopping}
        onClick={() => {
          stop(runId);
        }}
      >
        Stop
      </Button>
    </div>
  );
}

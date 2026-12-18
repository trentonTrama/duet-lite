import {
  getRunOptions,
  getRunQueryKey,
  getTaskQueryKey,
  listTaskRunsOptions,
  listTaskRunsQueryKey,
  updateRunMutation,
} from '@duet-lite/contract/react-query';
import type { RunEnvironment, Task } from '@duet-lite/contract/types';
import { runStatusLook } from '@duet-lite/design-system';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Badge, Button, Switch, useToast } from '../../../components/ui/index.ts';
import { cn } from '../../../lib/cn.ts';
import { Cost } from '../../spend/index.ts';
import { useTaskUpdate } from '../hooks/useTaskUpdate.ts';
import { SessionButtons } from './SessionButtons.tsx';

/**
 * Today's Claude bar, under a TODO's details: what Claude is doing and Stop, or where it works;
 * the Claude switch; and under it, what the last run loaded.
 */
export function TaskClaudeBar({ task }: { task: Task }) {
  const runs = useQuery(listTaskRunsOptions({ path: { taskId: task.id } }));
  const { update } = useTaskUpdate(task.id);
  // The newest first, so the first that says is the latest.
  const loaded = runs.data?.find((run) => run.environment !== null)?.environment;
  const tokens = runs.data?.find((run) => run.contextTokens !== null)?.contextTokens;
  // Before #38 the real server may not have runs yet: the bar works without them, and says so.
  const runsFailed = runs.isError;
  // Compact and Fresh start need a session to act on, as today.
  const hasSession = runs.data?.some((run) => run.sessionId !== null) === true;
  return (
    <div className="mt-4">
      <div className="flex flex-wrap items-center gap-3 rounded-md bg-sunk px-3 py-2 text-sm text-body inset-shadow-press">
        {task.activeRunId !== null ? (
          <Working
            task={task}
            runId={task.activeRunId}
            queued={runs.data?.filter((run) => run.status === 'queued').length ?? 0}
          />
        ) : (
          <span className="min-w-0 flex-1 truncate">
            {task.isClaudeEnabled ? (
              <>
                ✻ Claude in <span className="font-mono text-xs text-strong">{task.cwd}</span>
              </>
            ) : (
              'Claude is off. Messages are just notes.'
            )}
          </span>
        )}
        {task.activeRunId === null && tokens != null && (
          <span
            className="font-mono text-2xs text-body"
            title="Context Claude reads on each message"
          >
            {Math.round(tokens / 1000)}k tokens
          </span>
        )}
        {runs.data && <Cost runs={runs.data} label="Claude on this TODO" onSunk />}
        {task.activeRunId === null && hasSession && <SessionButtons taskId={task.id} />}
        <Switch
          size="sm"
          label="Claude"
          checked={task.isClaudeEnabled}
          onChange={(event) => {
            update({ isClaudeEnabled: event.target.checked });
          }}
        />
      </div>
      {loaded && <Loaded environment={loaded} />}
      {runsFailed && (
        <p role="alert" className="mt-1 flex items-center gap-2 px-3 text-xs text-body">
          Couldn’t load Claude’s runs.
          <Button size="sm" variant="ghost" onClick={() => void runs.refetch()}>
            Try again
          </Button>
        </p>
      )}
    </div>
  );
}

/** While a run works on the TODO: its status, what it's doing, how many wait, and Stop. */
function Working({ task, runId, queued }: { task: Task; runId: number; queued: number }) {
  const run = useQuery(getRunOptions({ path: { runId } }));
  const client = useQueryClient();
  const toast = useToast();
  const stop = useMutation({
    ...updateRunMutation(),
    onSuccess: (stopped) => {
      toast('Stopping Claude…');
      client.setQueryData(getRunQueryKey({ path: { runId } }), stopped);
      const path = { taskId: task.id };
      return Promise.all([
        client.invalidateQueries({ queryKey: getTaskQueryKey({ path }) }),
        client.invalidateQueries({ queryKey: listTaskRunsQueryKey({ path }) }),
      ]);
    },
    onError: () => {
      toast('Couldn’t stop Claude. Try again.');
    },
  });
  const status = run.data?.status ?? 'running';
  const look = runStatusLook[status];
  // Until the TODO says so too, a run that has ended can't be stopped.
  const ended = status !== 'running' && status !== 'queued';
  return (
    <>
      <Badge tone={look.tone} dot={look.dot}>
        {look.label}
      </Badge>
      <span role="status" className="min-w-0 flex-1 truncate">
        {run.data?.activity ?? 'Claude is working…'}
        {queued > 0 && ` · ${String(queued)} queued`}
      </span>
      <Button
        size="sm"
        disabled={stop.isPending || ended}
        onClick={() => {
          stop.mutate({ path: { runId }, body: { status: 'stopped' } });
        }}
      >
        Stop
      </Button>
    </>
  );
}

/** What the last run had to work with. It warns when no tool server connected. */
function Loaded({ environment }: { environment: RunEnvironment }) {
  const connected = environment.mcpServers.filter((server) => server.status === 'connected');
  const other = environment.mcpServers.length - connected.length;
  const names = connected.map((server) => server.name.replace(/^claude\.ai /, ''));
  return (
    <p
      aria-label="What the last run loaded"
      className={cn(
        'mt-1 flex flex-wrap gap-x-3 px-3 font-mono text-2xs',
        connected.length ? 'text-muted' : 'text-danger-600',
      )}
    >
      <span>
        Last run: <span className="text-strong">{environment.permissionMode}</span> mode
      </span>
      <span title={environment.mcpServers.map((s) => `${s.name}: ${s.status}`).join('\n')}>
        MCP: {names.length ? names.join(', ') : 'none connected'}
        {other > 0 && ` (${String(other)} not connected)`} · {environment.mcpToolCount} tools
      </span>
      <span>{environment.skillCount} skills</span>
    </p>
  );
}

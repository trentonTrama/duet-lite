import {
  createTaskRunMutation,
  getTaskQueryKey,
  listTaskRunsQueryKey,
} from '@duet-lite/contract/react-query';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Button, Dialog, useToast } from '../../../components/ui/index.ts';
import { apiErrorMessage } from '../../../lib/apiError.ts';

/**
 * Today's Compact and Fresh start, for a TODO whose Claude has a session. Compact summarizes
 * older turns in place; Fresh start writes a handoff, then the next message starts a new session
 * from it. Fresh start asks first, as today.
 */
export function SessionButtons({ taskId }: { taskId: number }) {
  const client = useQueryClient();
  const toast = useToast();
  const [confirming, setConfirming] = useState(false);
  const path = { taskId };
  const start = useMutation({
    ...createTaskRunMutation(),
    onSuccess: (_, { body }) => {
      toast(body.kind === 'compact' ? 'Compacting…' : 'Writing handoff…');
      return Promise.all([
        client.invalidateQueries({ queryKey: getTaskQueryKey({ path }) }),
        client.invalidateQueries({ queryKey: listTaskRunsQueryKey({ path }) }),
      ]);
    },
    onError: (error) => {
      toast(apiErrorMessage(error, 'Couldn’t start it. Try again.'));
    },
  });
  return (
    <>
      <Button
        size="sm"
        variant="ghost"
        disabled={start.isPending}
        title="Summarize older turns in place (/compact). Keeps the same session."
        onClick={() => {
          start.mutate({ path, body: { kind: 'compact' } });
        }}
      >
        Compact
      </Button>
      <Button
        size="sm"
        variant="ghost"
        disabled={start.isPending}
        title="Write a handoff summary, then start a brand-new session from it."
        onClick={() => {
          setConfirming(true);
        }}
      >
        Fresh start
      </Button>
      <Dialog
        open={confirming}
        onOpenChange={setConfirming}
        title="Start a fresh Claude session for this TODO?"
        description="Claude writes a handoff summary first; your next message starts a new session from it. The old session is kept."
        footer={
          <>
            <Button
              onClick={() => {
                setConfirming(false);
              }}
            >
              Cancel
            </Button>
            <Button
              variant="primary"
              onClick={() => {
                setConfirming(false);
                start.mutate({ path, body: { kind: 'fresh' } });
              }}
            >
              Fresh start
            </Button>
          </>
        }
      />
    </>
  );
}

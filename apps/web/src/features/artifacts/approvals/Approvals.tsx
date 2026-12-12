import { Button } from '../../../components/ui/index.ts';
import { Notice } from '../components/Notice.tsx';
import { ApprovalCard } from './ApprovalCard.tsx';
import { useApprovals, type ApprovalOwner } from './useApprovals.ts';

/**
 * The Slack and Jira calls Claude tried to make for a TODO, meeting, conversation or run: each
 * waits here until the user approves that exact call, as today's Approvals tab.
 */
export function Approvals({ owner }: { owner: ApprovalOwner }) {
  const approvals = useApprovals(owner);
  const list = approvals.data ?? [];

  if (approvals.isPending) return <Notice busy>Loading approvals…</Notice>;
  if (approvals.isError)
    return (
      <Notice
        action={
          <Button size="sm" onClick={() => void approvals.refetch()}>
            Try again
          </Button>
        }
      >
        Couldn’t load the approvals.
      </Notice>
    );
  if (list.length === 0)
    return (
      <Notice>
        No approvals yet. When Claude tries to post to Slack or Jira, the exact call waits here
        until you approve it.
      </Notice>
    );

  const sent = list.filter((approval) => approval.status === 'sent').length;
  const waiting = list.filter((approval) => approval.status === 'pending').length;
  return (
    <section aria-label="Approvals" className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted">
        <p>
          {list.length} action{list.length === 1 ? '' : 's'} · {sent} completed
          {waiting ? (
            <>
              {' · '}
              <strong className="font-medium text-strong">{waiting} to approve</strong>
            </>
          ) : null}
        </p>
        <span className="flex-1" />
        <p>Slack and Jira calls go out only after you approve them, one at a time.</p>
      </div>
      {list.map((approval) => (
        <ApprovalCard key={approval.id} approval={approval} />
      ))}
    </section>
  );
}

import type { Approval } from '@duet-lite/contract/types';
import { approvalStatusLook } from '@duet-lite/design-system';
import { useState } from 'react';
import {
  Badge,
  Button,
  Card,
  Dialog,
  Field,
  Textarea,
  useToast,
} from '../../../components/ui/index.ts';
import { ago } from '../format.ts';
import { errorMessage } from '../hooks/useArtifacts.ts';
import { reveal } from './callInWords.ts';
import { toolName, useDecide } from './useApprovals.ts';

/** Exactly what would be sent: every field of the input, in full, never cut or disguised. */
function ExactCall({ approval }: { approval: Approval }) {
  return (
    <div className="flex flex-col gap-1.5">
      <code className="font-mono text-xs text-strong">{toolName(approval.tool)}</code>
      <pre
        aria-label="Exactly what would be sent"
        className="max-h-[50vh] overflow-auto rounded-md bg-sunk p-3 font-mono text-xs whitespace-pre-wrap text-body inset-shadow-press"
      >
        {reveal(JSON.stringify(approval.input, null, 2))}
      </pre>
    </div>
  );
}

const happened: Partial<Record<Approval['status'], string>> = {
  approved: 'Approved. A run is sending exactly this, once.',
  failed: 'Not sent: the run didn’t make this exact call. It needs a new yes to try again.',
  rejected: 'Rejected. Nothing was sent.',
};

/** One call Claude wants to make, with when it asked and where it stands, as the panel lists it. */
export function ApprovalCard({ approval }: { approval: Approval }) {
  const look = approvalStatusLook[approval.status];
  return (
    <Card variant="outlined" className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <span className="text-sm text-body">{approval.reason || 'Wants to make this call'}</span>
        <span className="font-mono text-2xs tracking-caps text-muted uppercase">
          {ago(approval.createdAt)}
        </span>
        <span className="flex-1" />
        <Badge tone={look.tone} dot={look.dot}>
          {look.label}
        </Badge>
      </div>
      <ApprovalBody approval={approval} />
    </Card>
  );
}

/**
 * The whole call and the user's decision on it, wherever it shows: the panel or the thread.
 * Approving is deliberate (#14): the call is shown in full, and Approve asks again with the call
 * in front of the user. Rejecting asks why, and Claude gets the reason. `askFirst` opens on that
 * second ask, for Retry in the thread; it's still the same ask, never a yes by itself.
 */
export function ApprovalBody({
  approval,
  askFirst = false,
}: {
  approval: Approval;
  askFirst?: boolean;
}) {
  const [asking, setAsking] = useState<'approve' | 'reject' | null>(askFirst ? 'approve' : null);
  const [reason, setReason] = useState('');
  // The decision just saved, until fresh data replaces it: no second yes for the same call.
  const [savedFor, setSavedFor] = useState<string | null | undefined>(undefined);
  const decide = useDecide();
  const toast = useToast();
  const canDecide =
    (approval.status === 'pending' || approval.status === 'failed') &&
    savedFor !== approval.decidedAt;

  const send = (status: 'approved' | 'rejected') => {
    decide.mutate(
      {
        path: { approvalId: approval.id },
        body: status === 'approved' ? { status } : { status, note: reason.trim() },
      },
      {
        onSuccess: () => {
          setSavedFor(approval.decidedAt);
          setAsking(null);
          setReason('');
          toast(status === 'approved' ? 'Approved: sending' : 'Rejected: nothing sent');
        },
      },
    );
  };
  // Closing can't take back a call already on its way, so it keeps the mutation: its toast
  // still says what happened. Cancel itself is disabled meanwhile, so it never seems to stop it.
  const close = () => {
    setAsking(null);
    if (!decide.isPending) decide.reset();
  };
  const failure = decide.isError && (
    <p role="alert" className="text-sm text-danger-600">
      {errorMessage(decide.error, 'Couldn’t save your decision. Nothing was sent.')}
    </p>
  );

  return (
    <>
      <ExactCall approval={approval} />
      {happened[approval.status] && (
        <p className="text-sm text-muted">{happened[approval.status]}</p>
      )}
      {approval.status === 'rejected' && approval.note && (
        <p className="text-sm text-body">Your reason: {approval.note}</p>
      )}
      {canDecide && (
        <div className="flex gap-2">
          {/* Secondary, not the vermilion main action: sending to other people is never the default. */}
          <Button
            size="sm"
            onClick={() => {
              setAsking('approve');
            }}
          >
            {approval.status === 'failed' ? 'Retry' : 'Approve & send'}
          </Button>
          {approval.status === 'pending' && (
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                setAsking('reject');
              }}
            >
              Reject
            </Button>
          )}
        </div>
      )}

      <Dialog
        open={asking === 'approve'}
        onOpenChange={(open) => {
          if (!open) close();
        }}
        size="lg"
        title="Send this exactly as shown?"
        description="It goes out to other people, once. Nothing else is sent."
        footer={
          <>
            {/* First, so Enter on opening doesn't send. */}
            <Button autoFocus disabled={decide.isPending} onClick={close}>
              Cancel
            </Button>
            <Button
              variant="primary"
              disabled={decide.isPending}
              onClick={() => {
                send('approved');
              }}
            >
              {decide.isPending ? 'Sending…' : 'Yes, send it'}
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-3">
          <ExactCall approval={approval} />
          {failure}
        </div>
      </Dialog>

      <Dialog
        open={asking === 'reject'}
        onOpenChange={(open) => {
          if (!open) close();
        }}
        title="Reject this call?"
        description="Nothing is sent. Claude gets your reason, so it can revise."
        footer={
          <>
            <Button disabled={decide.isPending} onClick={close}>
              Cancel
            </Button>
            <Button
              variant="danger"
              disabled={!reason.trim() || decide.isPending}
              onClick={() => {
                send('rejected');
              }}
            >
              Reject
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-3">
          <Field label="Why not?" required>
            <Textarea
              value={reason}
              autoFocus
              rows={3}
              onChange={(event) => {
                setReason(event.target.value);
              }}
            />
          </Field>
          {failure}
        </div>
      </Dialog>
    </>
  );
}

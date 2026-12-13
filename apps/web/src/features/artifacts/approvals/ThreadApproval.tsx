import type { Approval } from '@duet-lite/contract/types';
import { approvalStatusLook } from '@duet-lite/design-system';
import { useState } from 'react';
import { Badge, Button } from '../../../components/ui/index.ts';
import { ago } from '../format.ts';
import { ApprovalBody } from './ApprovalCard.tsx';
import { callInWords } from './callInWords.ts';

/** Where it stands, in a line, while the card is closed. Open, the body says it in full. */
function where(approval: Approval) {
  switch (approval.status) {
    case 'pending':
      return 'Waiting for you.';
    case 'approved':
      return 'Approved. Sending it now.';
    case 'sent':
      return approval.sentAt ? `Sent ${ago(approval.sentAt)}.` : 'Sent.';
    case 'rejected':
      return approval.note ? `Rejected: ${approval.note}` : 'Rejected. Nothing was sent.';
    case 'failed':
      return 'Not sent. It needs a new yes to try again.';
  }
}

/**
 * An approval in the conversation it was asked in, at the point it was asked (#160): what the
 * call does and where it stands, kept live by the approval's events. Opening it shows the call
 * exactly as the Approvals panel does, with the same Approve and Reject: the card adds no new
 * way to approve, and Retry only opens the same second ask.
 */
export function ThreadApproval({ approval }: { approval: Approval }) {
  const [open, setOpen] = useState(false);
  const [retrying, setRetrying] = useState(false);
  const look = approvalStatusLook[approval.status];
  const words = callInWords(approval);
  return (
    // In line with the messages' text, past their avatars.
    <li aria-label={`Approval: ${words}`} className="pl-11">
      <div className="flex flex-col gap-2 rounded-md border border-border px-3 py-2">
        <button
          type="button"
          aria-expanded={open}
          className="flex min-w-0 items-center gap-2 text-left"
          onClick={() => {
            setOpen(!open);
            setRetrying(false);
          }}
        >
          <span className="font-mono text-2xs tracking-caps text-muted uppercase">Approval</span>
          <span className="min-w-0 flex-1 truncate text-sm font-medium text-strong">{words}</span>
          <Badge tone={look.tone} dot={look.dot}>
            {look.label}
          </Badge>
        </button>
        {!open && (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
            {approval.reason && <span className="text-body">{approval.reason}</span>}
            <span className="text-muted">{where(approval)}</span>
            {approval.status === 'failed' && (
              <Button
                size="sm"
                onClick={() => {
                  setRetrying(true);
                  setOpen(true);
                }}
              >
                Retry
              </Button>
            )}
          </div>
        )}
        {open && (
          <>
            {approval.reason && <p className="text-sm text-body">{approval.reason}</p>}
            <ApprovalBody approval={approval} askFirst={retrying} />
          </>
        )}
      </div>
    </li>
  );
}

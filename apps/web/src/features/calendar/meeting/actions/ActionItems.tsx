import { listMeetingPeopleOptions } from '@duet-lite/contract/react-query';
import type { Meeting } from '@duet-lite/contract/types';
import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { useId } from 'react';
import { Button } from '../../../../components/ui/index.ts';
import { ActionItemForm } from './ActionItemForm.tsx';
import { ActionItemRow } from './ActionItemRow.tsx';
import { byOwner, type OwnerGroup } from './owners.ts';
import { useActionItems } from './useActionItems.ts';

/**
 * What the meeting agreed to do, by owner with the user's first, and for each the open ones, then
 * done, then dismissed. Its tab counts the open ones. The user decides which get a TODO.
 */
export function ActionItems({ meeting }: { meeting: Meeting }) {
  const items = useActionItems(meeting.id);
  const people = useQuery(listMeetingPeopleOptions({ path: { meetingId: meeting.id } }));
  const order = { open: 0, done: 1, dismissed: 2 };
  const sorted = [...(items.data ?? [])].sort((a, b) => order[a.status] - order[b.status]);
  return (
    <div className="flex flex-col gap-4">
      {items.isPending && <p className="text-sm text-muted">Loading the action items…</p>}
      {items.isError && (
        <p role="alert" className="text-sm text-body">
          Couldn’t load the action items.{' '}
          <Button variant="link" onClick={() => void items.refetch()}>
            Try again
          </Button>
        </p>
      )}
      {items.isSuccess && sorted.length === 0 && (
        <p className="text-sm text-muted">Nothing agreed yet. Add what people agree to do.</p>
      )}
      {byOwner(sorted, meeting.attendees, people.data).map((group) => (
        <OwnerItems key={group.key} meeting={meeting} group={group} />
      ))}
      {/* Nothing new is agreed at a cancelled meeting. What it agreed before still stands, so its
          items can still be done, changed and given TODOs. */}
      {!meeting.isCancelled && <ActionItemForm meeting={meeting} />}
    </div>
  );
}

function OwnerItems({ meeting, group }: { meeting: Meeting; group: OwnerGroup }) {
  const heading = useId();
  return (
    <section aria-labelledby={heading}>
      <h2 id={heading} className="text-sm font-medium text-strong">
        {group.personId !== null ? (
          // Everything they agreed to, in every meeting, is on their page.
          <Link
            to="/people/$personId"
            params={{ personId: String(group.personId) }}
            className="underline decoration-accent-300 underline-offset-2 hover:text-link"
          >
            {group.name}
          </Link>
        ) : group.isMe ? (
          'You'
        ) : (
          (group.name ?? 'No owner')
        )}
      </h2>
      <ul className="flex flex-col divide-y divide-border-subtle">
        {group.items.map((item) => (
          <li key={item.id}>
            <ActionItemRow meeting={meeting} item={item} />
          </li>
        ))}
      </ul>
    </section>
  );
}

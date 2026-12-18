import { listPeopleOptions } from '@duet-lite/contract/react-query';
import type { Person } from '@duet-lite/contract/types';
import { useQuery } from '@tanstack/react-query';
import { Link, useParams } from '@tanstack/react-router';
import { Plus } from 'lucide-react';
import { useState } from 'react';
import { buttonVariants, Input, LoadError, Loading } from '../../../components/ui/index.ts';
import { formatAgo } from '../../../lib/format.ts';

const rowClass =
  'flex flex-col gap-1 rounded-md px-2 py-2 outline-none [transition:var(--transition-control)] hover:bg-paper-0 focus-visible:ring-3 focus-visible:ring-focus aria-[current=page]:bg-paper-0 aria-[current=page]:shadow-sm';

const plain = (text: string) => text.trim().toLowerCase();

/** The sidebar's list on People: Add a person, a search, then everyone by name. */
export function PeopleList() {
  const people = useQuery(listPeopleOptions());
  const { personId } = useParams({ strict: false });
  const [search, setSearch] = useState('');
  const words = plain(search).split(/\s+/).filter(Boolean);
  const shown = (people.data ?? []).filter((person) =>
    words.every((word) => plain(`${person.name} ${person.email ?? ''}`).includes(word)),
  );
  return (
    <div className="flex flex-col gap-1 p-2">
      <Link to="/people" className={buttonVariants({ size: 'sm', className: 'mb-1 self-start' })}>
        <Plus aria-hidden /> Add a person
      </Link>
      <Input
        size="sm"
        type="search"
        aria-label="Search people"
        placeholder="Search people…"
        value={search}
        onChange={(event) => {
          setSearch(event.target.value);
        }}
        className="mt-1 mb-1"
      />
      {people.isPending ? (
        <Loading className="px-2">Loading people…</Loading>
      ) : !people.data ? (
        <LoadError
          className="px-2"
          error={people.error}
          what="Couldn’t load the people."
          onRetry={() => void people.refetch()}
        />
      ) : shown.length === 0 ? (
        <p className="px-2 py-4 text-sm text-muted">
          {people.data.length ? (
            'Nobody matches.'
          ) : (
            <>
              Nobody yet.
              <br />
              People you meet with are added as your calendar syncs.
            </>
          )}
        </p>
      ) : (
        <ul aria-label="People" className="flex flex-col gap-0.5">
          {shown.map((person) => (
            <li key={person.id}>
              <PersonItem person={person} isCurrent={String(person.id) === personId} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function PersonItem({ person, isCurrent }: { person: Person; isCurrent: boolean }) {
  const open = person.openActionItemCount;
  return (
    <Link
      to="/people/$personId"
      params={{ personId: String(person.id) }}
      aria-current={isCurrent ? 'page' : undefined}
      className={rowClass}
    >
      <span className="truncate text-sm text-strong">{person.name || person.email}</span>
      <span className="flex flex-wrap gap-x-2 text-xs text-muted">
        {open > 0 && <span>{open} open</span>}
        <span>{person.lastMetAt ? `met ${formatAgo(person.lastMetAt)}` : 'not met yet'}</span>
      </span>
    </Link>
  );
}

import { getPersonOptions } from '@duet-lite/contract/react-query';
import type { Person } from '@duet-lite/contract/types';
import { useQuery } from '@tanstack/react-query';
import { Link, useNavigate, useParams } from '@tanstack/react-router';
import { Mail } from 'lucide-react';
import { useState } from 'react';
import {
  Button,
  Dialog,
  LoadError,
  Loading,
  Markdown,
  useToast,
} from '../../../components/ui/index.ts';
import { apiErrorMessage, isNotFound, retryUnlessNotFound } from '../../../lib/apiError.ts';
import { useDeletePerson } from '../hooks/usePeople.ts';
import { PersonActionItems } from './PersonActionItems.tsx';
import { PersonConversations } from './PersonConversations.tsx';
import { PersonForm } from './PersonForm.tsx';
import { PersonMeetings } from './PersonMeetings.tsx';

const frame = 'mx-auto max-w-4xl px-8 py-6';
const link = 'text-link underline decoration-accent-300 underline-offset-2';

/** `#/people/4`: someone, what they agreed to do, your meetings with them, and conversations. */
export function PersonPage() {
  const { personId = '' } = useParams({ strict: false });
  const id = Number(personId);
  const person = useQuery({
    ...getPersonOptions({ path: { personId: id } }),
    enabled: id > 0,
    retry: retryUnlessNotFound,
  });
  if (!(id > 0) || (person.isError && isNotFound(person.error)))
    return (
      <div className={frame}>
        <h1 className="text-2xl">Person not found</h1>
        <p className="mt-2 text-sm text-body">
          They may have been deleted.{' '}
          <Link to="/people" className={link}>
            Back to people
          </Link>
        </p>
      </div>
    );
  if (!person.data)
    return (
      <div className={frame}>
        <h1 className="text-2xl">Person</h1>
        {person.isPending ? (
          <Loading>Loading…</Loading>
        ) : (
          <LoadError
            error={person.error}
            what="Couldn’t load them."
            onRetry={() => void person.refetch()}
          />
        )}
      </div>
    );
  return <PersonView key={id} person={person.data} />;
}

function PersonView({ person }: { person: Person }) {
  const [editing, setEditing] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const name = person.name || person.email || 'Someone';
  if (editing)
    return (
      <div className={frame}>
        <h1 className="mb-5 text-2xl">Edit {name}</h1>
        <PersonForm
          person={person}
          onDone={() => {
            setEditing(false);
          }}
        />
      </div>
    );
  return (
    <div className={`${frame} flex flex-col gap-8`}>
      <header className="flex flex-col gap-2">
        <div className="flex flex-wrap items-start gap-3">
          <h1 className="text-2xl">{name}</h1>
          <div className="ml-auto flex gap-1">
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                setEditing(true);
              }}
            >
              Edit
            </Button>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                setDeleting(true);
              }}
            >
              Delete
            </Button>
          </div>
        </div>
        {person.email && (
          <a
            href={`mailto:${person.email}`}
            className={`inline-flex items-center gap-1 text-sm ${link}`}
          >
            <Mail aria-hidden className="size-3.5" />
            {person.email}
          </a>
        )}
        {person.notes.trim() ? (
          <Markdown className="text-sm text-body">{person.notes}</Markdown>
        ) : (
          <p className="text-sm text-muted">
            No notes yet. Edit to add what to remember about them.
          </p>
        )}
      </header>
      <PersonActionItems person={person} />
      <PersonConversations person={person} name={name} />
      <PersonMeetings person={person} />
      {deleting && (
        <DeletePerson
          person={person}
          name={name}
          onDone={() => {
            setDeleting(false);
          }}
        />
      )}
    </div>
  );
}

function DeletePerson({
  person,
  name,
  onDone,
}: {
  person: Person;
  name: string;
  onDone: () => void;
}) {
  const remove = useDeletePerson();
  const toast = useToast();
  const navigate = useNavigate();
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onDone();
      }}
      title={`Delete ${name}?`}
      description="Their action items keep the owner’s name, and conversations about them stay, untagged. A calendar sync adds them back if they’re invited again."
      footer={
        <>
          <Button onClick={onDone}>Cancel</Button>
          <Button
            variant="danger"
            disabled={remove.isPending}
            onClick={() => {
              remove.mutate(
                { path: { personId: person.id } },
                {
                  onSuccess: () => {
                    toast(`${name} deleted`);
                    onDone();
                    void navigate({ to: '/people' });
                  },
                  onError: (error) => {
                    toast(apiErrorMessage(error, 'Couldn’t delete them.'));
                  },
                },
              );
            }}
          >
            Delete
          </Button>
        </>
      }
    />
  );
}

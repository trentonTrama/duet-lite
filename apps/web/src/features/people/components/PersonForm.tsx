import type { Person } from '@duet-lite/contract/types';
import { useId, useState } from 'react';
import { Button, Field, Input, Textarea } from '../../../components/ui/index.ts';
import { apiErrorMessage } from '../../../lib/apiError.ts';
import { useCreatePerson, useUpdatePerson } from '../hooks/usePeople.ts';

/** A person's name, email and notes: a new one, or changes to `person`. */
export function PersonForm({
  person,
  onDone,
  onSaved,
}: {
  person?: Person;
  onDone?: () => void;
  onSaved?: (person: Person) => void;
}) {
  const formId = useId();
  const [name, setName] = useState(person?.name ?? '');
  const [email, setEmail] = useState(person?.email ?? '');
  const [notes, setNotes] = useState(person?.notes ?? '');
  const create = useCreatePerson();
  const update = useUpdatePerson();
  const saving = create.isPending || update.isPending;
  const error = create.error ?? update.error;
  const submit = () => {
    const body = { name: name.trim(), email: email.trim() || null, notes };
    const done = {
      onSuccess: (saved: Person) => {
        onSaved?.(saved);
        onDone?.();
      },
    };
    if (person) update.mutate({ path: { personId: person.id }, body }, done);
    else create.mutate({ body }, done);
  };
  return (
    <form
      id={formId}
      className="flex max-w-xl flex-col gap-5"
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
    >
      <Field label="Name" required>
        <Input
          value={name}
          onChange={(event) => {
            setName(event.target.value);
          }}
        />
      </Field>
      <Field label="Email" hint="How meetings find them. One person each.">
        <Input
          type="email"
          value={email}
          onChange={(event) => {
            setEmail(event.target.value);
          }}
        />
      </Field>
      <Field label="Notes" hint="Your own. Agents read them in a conversation about this person.">
        <Textarea
          rows={4}
          value={notes}
          onChange={(event) => {
            setNotes(event.target.value);
          }}
        />
      </Field>
      {error && (
        <p role="alert" className="text-sm text-danger-600">
          {apiErrorMessage(error, 'Couldn’t save them.')}
        </p>
      )}
      <div className="flex gap-2">
        <Button
          type="submit"
          variant={person ? 'secondary' : 'primary'}
          disabled={saving || !name.trim()}
        >
          {saving ? 'Saving…' : person ? 'Save' : 'Add person'}
        </Button>
        {onDone && (
          <Button variant="ghost" onClick={onDone} disabled={saving}>
            Cancel
          </Button>
        )}
      </div>
    </form>
  );
}

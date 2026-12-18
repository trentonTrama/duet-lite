import { useNavigate } from '@tanstack/react-router';
import { PersonForm } from './PersonForm.tsx';

/** `#/people`: what People is, and a form to add someone the calendar hasn't. */
export function PeoplePage() {
  const navigate = useNavigate();
  return (
    <div className="mx-auto max-w-4xl px-8 py-6">
      <h1 className="text-2xl">People</h1>
      <p className="mt-2 mb-6 max-w-xl text-sm text-body">
        Everyone you meet with, added as your calendar syncs. Open someone to see what they agreed
        to do, the meetings you had with them, and your conversations about them.
      </p>
      <h2 className="mb-3 text-lg">Add a person</h2>
      <PersonForm
        onSaved={(person) =>
          void navigate({ to: '/people/$personId', params: { personId: String(person.id) } })
        }
      />
    </div>
  );
}

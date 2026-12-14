import { listBuiltInPromptsOptions } from '@duet-lite/contract/react-query';
import type { BuiltInPrompt, Settings } from '@duet-lite/contract/types';
import { useQuery } from '@tanstack/react-query';
import {
  Button,
  Field,
  LoadError,
  Loading,
  Textarea,
  useToast,
} from '../../../components/ui/index.ts';
import { useDraft } from '../../../lib/live/useDraft.ts';
import { useUpdateSettings } from '../../memory/index.ts';
import { Section, saveError } from './parts.tsx';

type Field = 'taskInstructions' | 'conversationInstructions' | 'meetingInstructions';
type Area = BuiltInPrompt['area'];

// Each place Claude works, its built-in prompts and the setting the user adds to them with.
const PLACES: { area: Area; field: Field; title: string; what: string }[] = [
  { area: 'task', field: 'taskInstructions', title: 'Tasks and TODOs', what: 'tasks and TODOs' },
  {
    area: 'conversation',
    field: 'conversationInstructions',
    title: 'Conversations',
    what: 'conversations',
  },
  { area: 'meeting', field: 'meetingInstructions', title: 'Meetings', what: 'meetings' },
];
/** What the user's additions can't change: shown, never edited. */
const FIXED: Area[] = ['user', 'policy'];
const MAX_LENGTH = 20000;

/**
 * What duet-lite tells Claude, and what the user adds to it. The built-in prompts are read-only:
 * additions go after them, and the drafts-only rules always go last, so an addition can refine
 * Claude's instructions but never loosen them.
 */
export function ClaudeInstructions({ settings }: { settings: Settings }) {
  const prompts = useQuery(listBuiltInPromptsOptions());
  const inArea = (areas: Area[]) => (prompts.data ?? []).filter((p) => areas.includes(p.area));
  return (
    <Section id="instructions" title="Claude’s instructions">
      <p className="text-sm text-body">
        What duet-lite tells Claude on each run, and what you add to it. Your additions come after
        the built-in prompts. The drafts-only rules always come last and win, so nothing you add
        lets Claude send, post or share for you.
      </p>
      {PLACES.map((place) => (
        <Place
          key={place.area}
          {...place}
          saved={settings[place.field]}
          prompts={prompts.data ? inArea([place.area]) : null}
        />
      ))}
      {prompts.isPending ? (
        <Loading>Loading the prompts…</Loading>
      ) : !prompts.data ? (
        <LoadError
          error={prompts.error}
          what="Couldn’t load the prompts."
          onRetry={() => void prompts.refetch()}
        />
      ) : (
        <Prompts
          summary="Drafts-only rules, and how your additions are framed (can’t be changed)"
          prompts={inArea(FIXED)}
        />
      )}
    </Section>
  );
}

function Place(props: {
  field: Field;
  title: string;
  what: string;
  saved: string;
  prompts: BuiltInPrompt[] | null;
}) {
  const text = useDraft(props.saved);
  const update = useUpdateSettings();
  const toast = useToast();
  const save = () => {
    update.mutate(
      { body: { [props.field]: text.draft } },
      {
        onSuccess: () => {
          toast('Saved');
        },
      },
    );
  };
  return (
    <div className="flex flex-col gap-2 border-t border-border-subtle pt-3">
      <h3 className="font-medium text-strong">{props.title}</h3>
      {props.prompts && (
        <Prompts summary={`Built-in prompts (${props.prompts.length})`} prompts={props.prompts} />
      )}
      <form
        className="flex flex-col gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          save();
        }}
      >
        <Field
          label={`Your instructions for ${props.what}`}
          hint="Added after the built-in prompts, on every run. Markdown."
          error={update.error ? saveError(update.error, 'Couldn’t save it.') : undefined}
        >
          <Textarea
            value={text.draft}
            maxLength={MAX_LENGTH}
            onChange={(event) => {
              text.setDraft(event.target.value);
              if (update.error) update.reset();
            }}
          />
        </Field>
        <div>
          <Button
            type="submit"
            aria-label={`Save your instructions for ${props.what}`}
            disabled={!text.edited || update.isPending}
          >
            Save
          </Button>
        </div>
      </form>
    </div>
  );
}

function Prompts({ summary, prompts }: { summary: string; prompts: BuiltInPrompt[] }) {
  return (
    <details>
      <summary className="cursor-pointer text-sm text-link">{summary}</summary>
      <p className="mt-2 text-sm text-muted">
        As written. Each <code>{'{{name}}'}</code> is filled in on the run.
      </p>
      <ul className="mt-2 flex flex-col gap-3">
        {prompts.map((prompt) => (
          <li key={prompt.name}>
            <h4 className="font-mono text-xs text-muted">{prompt.name}</h4>
            <pre className="mt-1 overflow-x-auto rounded-md bg-sunk p-3 font-mono text-xs leading-relaxed whitespace-pre-wrap text-strong inset-shadow-press">
              {prompt.text}
            </pre>
          </li>
        ))}
      </ul>
    </details>
  );
}

import type { Conversation, ConversationTag } from '@duet-lite/contract/types';
import { Link } from '@tanstack/react-router';
import { X } from 'lucide-react';
import { useId, useState } from 'react';
import {
  Button,
  Dialog,
  Field,
  Radio,
  RadioGroup,
  Select,
  Tag,
} from '../../../components/ui/index.ts';
import { type Taggable, useSaveTags, useTaggable, useTagName } from '../hooks/useTags.ts';
import { sameTag, tagKind, tagLabel } from '../lib/tags.ts';

/**
 * What a conversation is about, as tags its agents can read. Each can be taken off, and a TODO,
 * meeting or project added. A tag doesn't move the conversation or let agents change anything.
 */
export function Tags({ conversation }: { conversation: Conversation }) {
  const { save, isSaving } = useSaveTags(conversation.id);
  const [adding, setAdding] = useState(false);
  const { tags } = conversation;
  return (
    <div className="mb-6 flex flex-wrap items-center gap-2">
      <ul aria-label="Tags" className="flex flex-wrap items-center gap-2">
        {tags.map((tag, index) => (
          <TagItem
            // Two passages of one artifact can share a heading, so the place in the list too.
            key={`${tag.resource}-${String(tag.resourceId)}-${String(index)}`}
            tag={tag}
            disabled={isSaving}
            onRemove={() => {
              save(tags.filter((other) => other !== tag));
            }}
          />
        ))}
      </ul>
      <Button
        size="sm"
        variant="ghost"
        onClick={() => {
          setAdding(true);
        }}
      >
        Tag
      </Button>
      {adding && (
        <AddTag
          tags={tags}
          isSaving={isSaving}
          onAdd={(tag) => {
            save([...tags, tag], () => {
              setAdding(false);
            });
          }}
          onClose={() => {
            setAdding(false);
          }}
        />
      )}
    </div>
  );
}

function TagItem({
  tag,
  disabled,
  onRemove,
}: {
  tag: ConversationTag;
  disabled: boolean;
  onRemove: () => void;
}) {
  const label = tagLabel(tag, useTagName(tag));
  const id = String(tag.resourceId);
  const link =
    tag.resource === 'task' ? (
      <Link to="/t/$taskId" params={{ taskId: id }} className="hover:text-strong">
        {label}
      </Link>
    ) : tag.resource === 'meeting' ? (
      <Link to="/c/$meetingId" params={{ meetingId: id }} className="hover:text-strong">
        {label}
      </Link>
    ) : tag.resource === 'project' ? (
      <Link to="/p/$projectId" params={{ projectId: id }} className="hover:text-strong">
        {label}
      </Link>
    ) : tag.resource === 'person' ? (
      <Link to="/people/$personId" params={{ personId: id }} className="hover:text-strong">
        {label}
      </Link>
    ) : (
      <span>
        {label}
        {tag.quote && <span className="sr-only">: “{tag.quote}”</span>}
      </span>
    );
  return (
    <li>
      <Tag className="pr-1">
        {link}
        <button
          type="button"
          aria-label={`Take off ${label}`}
          disabled={disabled}
          onClick={onRemove}
          className="inline-flex size-5 items-center justify-center rounded-full text-muted outline-none hover:bg-sunk hover:text-strong focus-visible:ring-3 focus-visible:ring-focus disabled:cursor-not-allowed disabled:text-faint [&_svg]:size-3.5"
        >
          <X aria-hidden />
        </button>
      </Tag>
    </li>
  );
}

const kinds: Taggable[] = ['task', 'meeting', 'project', 'person'];

function AddTag({
  tags,
  isSaving,
  onAdd,
  onClose,
}: {
  tags: ConversationTag[];
  isSaving: boolean;
  onAdd: (tag: ConversationTag) => void;
  onClose: () => void;
}) {
  const formId = useId();
  const [kind, setKind] = useState<Taggable>('task');
  const [chosen, setChosen] = useState('');
  const taggable = useTaggable(kind);
  // What's already tagged isn't offered again.
  const offered = taggable.items.filter(
    ({ id }) => !tags.some((tag) => sameTag(tag, { resource: kind, resourceId: id })),
  );
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !isSaving) onClose();
      }}
      title="Tag this conversation"
      description="Its agents can read what’s tagged. A tag doesn’t move the conversation."
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={isSaving}>
            Cancel
          </Button>
          <Button type="submit" form={formId} variant="primary" disabled={!chosen || isSaving}>
            Tag
          </Button>
        </>
      }
    >
      <form
        id={formId}
        className="flex flex-col gap-5"
        onSubmit={(event) => {
          event.preventDefault();
          if (chosen)
            onAdd({ resource: kind, resourceId: Number(chosen), section: null, quote: null });
        }}
      >
        <RadioGroup
          legend="What it’s about"
          name="tag-kind"
          value={kind}
          onValueChange={(value) => {
            setKind(value as Taggable);
            setChosen('');
          }}
        >
          {kinds.map((each) => (
            <Radio key={each} value={each} label={tagKind[each]} />
          ))}
        </RadioGroup>
        <Field
          label={tagKind[kind]}
          error={taggable.isError ? 'Couldn’t load them. Close this and try again.' : undefined}
          hint={
            taggable.isPending
              ? 'Loading…'
              : offered.length === 0
                ? 'Nothing more to tag.'
                : undefined
          }
        >
          <Select
            value={chosen}
            onChange={(event) => {
              setChosen(event.target.value);
            }}
          >
            <option value="">Choose one</option>
            {offered.map(({ id, name }) => (
              <option key={id} value={String(id)}>
                {name}
              </option>
            ))}
          </Select>
        </Field>
      </form>
    </Dialog>
  );
}

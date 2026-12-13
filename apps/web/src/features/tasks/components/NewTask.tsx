import { createTaskMutation, listProjectsOptions } from '@duet-lite/contract/react-query';
import type { Task } from '@duet-lite/contract/types';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { Plus } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Button,
  canDictate,
  Checkbox,
  Dialog,
  Dictate,
  Field,
  Input,
  Select,
  stopDictation,
  Textarea,
  useToast,
} from '../../../components/ui/index.ts';
import { useCommand } from '../../../lib/commands.ts';
import { errorMessage, refreshTaskLists } from '../hooks/useTaskUpdate.ts';

// The folder last used, offered again next time, as today.
const cwdKey = 'duet.cwd';
const read = (key: string) => {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
};

/** The project a new TODO lands in: its parent's, or the one the sidebar is filtered to. */
function startingProject(parent: Task | undefined): number | null {
  if (parent) return parent.projectId;
  const filter = Number(read('duet.projectFilter'));
  return Number.isInteger(filter) && filter > 0 ? filter : null;
}

interface NewTaskProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Makes it a sub-TODO of this one. */
  parent?: Task;
  /** Starts dictating into the description, as V does. */
  voice?: boolean;
}

/**
 * Today's New TODO form: an optional title, the description, the project, Claude's folder, and
 * "Have Claude plan it". It needs a title or a description. Creating it opens it.
 */
/** The header's New TODO button, with its form. */
export function NewTaskButton() {
  const [open, setOpen] = useState(false);
  const [voice, setVoice] = useState(false);
  // N, from the app's keymap; and V, which starts dictating too, where there's dictation.
  useCommand('new-task', () => {
    setVoice(false);
    setOpen(true);
  });
  useCommand(
    'voice-task',
    () => {
      setVoice(true);
      setOpen(true);
    },
    canDictate(),
  );
  return (
    <>
      <Button
        size="sm"
        onClick={() => {
          setVoice(false);
          setOpen(true);
        }}
      >
        <Plus />
        New TODO
      </Button>
      {/* Outside the page's header, whose banner landmark mustn't hold the form's own header. */}
      {createPortal(<NewTask open={open} onOpenChange={setOpen} voice={voice} />, document.body)}
    </>
  );
}

export function NewTask({ open, onOpenChange, parent, voice }: NewTaskProps) {
  // Mounted only while open, so each time starts from a clean form.
  return open ? <NewTaskForm onOpenChange={onOpenChange} parent={parent} voice={voice} /> : null;
}

function NewTaskForm({ onOpenChange, parent, voice = false }: Omit<NewTaskProps, 'open'>) {
  const client = useQueryClient();
  const toast = useToast();
  const navigate = useNavigate();
  const projects = useQuery(listProjectsOptions()).data ?? [];
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [picked, setProjectId] = useState(() => startingProject(parent));
  // The sidebar may still be filtered to a project deleted since: that one isn't offered.
  const projectId =
    picked !== null && projects.length && !projects.some((p) => p.id === picked) ? null : picked;
  const [cwd, setCwd] = useState(() => parent?.cwd ?? read(cwdKey) ?? '');
  const [plan, setPlan] = useState(true);
  const [missing, setMissing] = useState(false);
  // The dialog's own effect opens it first (a child's effects run before its parent's), and Chrome
  // then focuses its scrolling body; the title is where typing should start, as today.
  const titleRef = useRef<HTMLInputElement>(null);
  const descriptionRef = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    // By voice, dictation has the description instead.
    if (!voice) titleRef.current?.focus();
  }, []);
  // isPending only changes on the next render: a second submit in the same tick must not post again.
  const sending = useRef(false);
  const create = useMutation({
    ...createTaskMutation(),
    onSuccess: (task) => {
      try {
        if (cwd.trim()) localStorage.setItem(cwdKey, cwd.trim());
      } catch {
        // It's only a convenience.
      }
      void refreshTaskLists(client);
      onOpenChange(false);
      void navigate({ to: '/t/$taskId', params: { taskId: String(task.id) } });
    },
    onError: (error) => {
      sending.current = false;
      toast(errorMessage(error, 'Couldn’t create the TODO. Try again.'));
    },
  });

  const submit = () => {
    if (sending.current) return;
    if (!title.trim() && !description.trim()) {
      setMissing(true);
      document.getElementById('new-task-description')?.focus();
      return;
    }
    sending.current = true;
    stopDictation();
    create.mutate({
      body: {
        ...(title.trim() && { title: title.trim() }),
        description,
        isClaudeEnabled: plan,
        projectId,
        ...(cwd.trim() && { cwd: cwd.trim() }),
        ...(parent && { parentId: parent.id }),
      },
    });
  };
  // Done projects drop out of the picker, unless it's the one already picked.
  const pickable = projects.filter((p) => p.status !== 'done' || p.id === projectId);

  return (
    <Dialog
      open
      onOpenChange={onOpenChange}
      title={parent ? `New sub-TODO of #${parent.id}` : 'New TODO'}
      description={parent?.title}
      footer={
        <>
          <Button
            disabled={create.isPending}
            onClick={() => {
              onOpenChange(false);
            }}
          >
            Cancel
          </Button>
          <Button variant="primary" disabled={create.isPending} onClick={submit}>
            Create <kbd className="font-mono text-2xs opacity-80">⌘↵</kbd>
          </Button>
        </>
      }
    >
      <form
        className="flex flex-col gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
        onKeyDown={(event) => {
          if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
            event.preventDefault();
            submit();
          }
        }}
      >
        <Field
          id="new-task-title"
          label="Title"
          hint="Optional: Claude names it from the description"
        >
          <Input
            ref={titleRef}
            autoComplete="off"
            value={title}
            onChange={(event) => {
              setTitle(event.target.value);
              setMissing(false);
            }}
            // Enter in the title creates it, as today.
            onKeyDown={(event) => {
              // Not while an input method is still composing the text.
              if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
                event.preventDefault();
                // The form's own ⌘↵ would submit it a second time.
                event.stopPropagation();
                submit();
              }
            }}
          />
        </Field>
        <Field
          id="new-task-description"
          label="Description"
          error={missing ? 'Write a title or a description' : undefined}
        >
          <Textarea
            ref={descriptionRef}
            rows={6}
            placeholder="What do you need to do? Details, links, people, deadline… (Markdown)"
            value={description}
            onChange={(event) => {
              setDescription(event.target.value);
              setMissing(false);
            }}
          />
        </Field>
        <Dictate target={descriptionRef} onChange={setDescription} labelled autoStart={voice} />
        <Field id="new-task-project" label="Project">
          <Select
            value={projectId ?? ''}
            onChange={(event) => {
              const next = event.target.value ? Number(event.target.value) : null;
              setProjectId(next);
              // A project with its own folder fills it in.
              const folder = projects.find((p) => p.id === next)?.cwd;
              if (folder) setCwd(folder);
            }}
          >
            <option value="">No project</option>
            {pickable.map((p) => (
              <option key={p.id} value={p.id}>
                {p.key} · {p.title}
              </option>
            ))}
          </Select>
        </Field>
        <Field id="new-task-cwd" label="Working directory for Claude">
          <Input
            className="font-mono"
            autoComplete="off"
            placeholder="The default folder"
            value={cwd}
            onChange={(event) => {
              setCwd(event.target.value);
            }}
          />
        </Field>
        <Checkbox
          label="Have Claude plan it and do the groundwork now"
          description="Research and drafts. It never sends anything."
          checked={plan}
          onChange={(event) => {
            setPlan(event.target.checked);
          }}
        />
      </form>
    </Dialog>
  );
}

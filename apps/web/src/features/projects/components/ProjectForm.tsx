import { getAppInfoOptions } from '@duet-lite/contract/react-query';
import type { Project } from '@duet-lite/contract/types';
import { useQuery } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { useRef, useState, type SyntheticEvent } from 'react';
import {
  Button,
  Dialog,
  Dictate,
  Field,
  Input,
  stopDictation,
  Textarea,
  useToast,
} from '../../../components/ui/index.ts';
import { apiErrorMessage } from '../../../lib/apiError.ts';
import { useDraft } from '../../../lib/live/useDraft.ts';
import {
  useCreateProject,
  useDeleteProject,
  useUpdateProject,
} from '../hooks/useProjectChanges.ts';

// As the API checks it: a letter, then up to nine letters or digits.
const KEY_PATTERN = /^[A-Za-z][A-Za-z0-9]{1,9}$/;

/** `#/p/new`, as today's form. */
export function NewProjectPage() {
  return (
    <div className="mx-auto max-w-4xl px-8 py-6">
      <ProjectForm />
    </div>
  );
}

/**
 * A new project's form, or a project's settings. Each field is a draft over the saved copy, so a
 * live update never overwrites what's being typed.
 */
export function ProjectForm({ project, onDone }: { project?: Project; onDone?: () => void }) {
  const isNew = !project;
  const navigate = useNavigate();
  const toast = useToast();
  const appInfo = useQuery(getAppInfoOptions());
  const title = useDraft(project?.title ?? '');
  const key = useDraft(project?.key ?? '');
  const brief = useDraft(project?.brief ?? '');
  const briefBox = useRef<HTMLTextAreaElement>(null);
  const contextFolder = useDraft(project?.contextFolder ?? '');
  const cwd = useDraft(project?.cwd ?? '');
  const create = useCreateProject();
  const update = useUpdateProject();
  const saving = create.isPending || update.isPending;
  const error = create.error ?? update.error;
  const keyError =
    key.draft && !KEY_PATTERN.test(key.draft)
      ? 'A letter, then 1 to 9 letters or digits.'
      : undefined;
  const changedElsewhere = [title, key, brief, contextFolder, cwd].some((d) => d.changedElsewhere);

  const submit = (event: SyntheticEvent) => {
    event.preventDefault();
    if (keyError) return;
    stopDictation();
    const body = {
      title: title.draft.trim(),
      ...(key.draft ? { key: key.draft.toUpperCase() } : {}),
      brief: brief.draft,
      contextFolder: contextFolder.draft.trim() || null,
      cwd: cwd.draft.trim() || null,
    };
    if (project)
      update.mutate(
        { path: { projectId: project.id }, body },
        {
          onSuccess: () => {
            toast('Saved');
            onDone?.();
          },
        },
      );
    else
      create.mutate(
        { body },
        {
          onSuccess: (created) => {
            toast(`Created ${created.key}`);
            void navigate({ to: '/p/$projectId', params: { projectId: String(created.id) } });
          },
        },
      );
  };

  const cancel = () => {
    if (onDone) onDone();
    else void navigate({ to: '/p' });
  };

  return (
    <form
      onSubmit={submit}
      // What the API refused was about the old values: changing one clears it.
      onChange={() => {
        if (create.error) create.reset();
        if (update.error) update.reset();
      }}
      autoComplete="off"
      className="flex flex-col gap-5"
    >
      <h1 className="text-2xl">{project ? `${project.key} settings` : 'New project'}</h1>
      {changedElsewhere && (
        <p role="status" className="text-sm text-body">
          This project changed while you were editing. Saving keeps your version.
        </p>
      )}
      <div className="flex gap-3">
        <Field label="Name" required className="flex-1">
          <Input
            value={title.draft}
            onChange={(event) => {
              title.setDraft(event.target.value);
            }}
            placeholder="Acme renewal"
            autoFocus
          />
        </Field>
        <Field label="Key" error={keyError} className="w-36">
          <Input
            value={key.draft}
            onChange={(event) => {
              key.setDraft(event.target.value.toUpperCase());
            }}
            placeholder="auto"
            maxLength={10}
            className="font-mono uppercase"
          />
        </Field>
      </div>
      <Field
        label="Brief for Claude"
        hint="Goal, deadline, people, links, constraints, what done looks like"
      >
        <Textarea
          ref={briefBox}
          rows={10}
          value={brief.draft}
          onChange={(event) => {
            brief.setDraft(event.target.value);
          }}
          placeholder="Renew Acme for FY27 by Jan 15. Buyer: Jane Doe. Legal: Raj. Target: flat price, 2-year term."
        />
      </Field>
      <Dictate target={briefBox} onChange={brief.setDraft} labelled />
      <Field
        label="Context folder (optional)"
        hint="Notes, specs, past work. Claude reads it on every TODO in the project and doesn’t change it."
      >
        <Input
          value={contextFolder.draft}
          onChange={(event) => {
            contextFolder.setDraft(event.target.value);
          }}
          placeholder="~/Documents/Acme"
          className="font-mono"
        />
      </Field>
      <Field label="Working directory for its TODOs (optional)">
        <Input
          value={cwd.draft}
          onChange={(event) => {
            cwd.setDraft(event.target.value);
          }}
          placeholder={appInfo.data?.defaultCwd}
          className="font-mono"
        />
      </Field>
      {error && (
        <p role="alert" className="text-sm text-danger-600">
          {apiErrorMessage(error, 'Couldn’t save the project.')}
        </p>
      )}
      <div className="flex items-center gap-2">
        {project && <DeleteProject project={project} />}
        <span className="flex-1" />
        <Button onClick={cancel}>Cancel</Button>
        <Button type="submit" variant="primary" disabled={saving || !title.draft.trim()}>
          {isNew ? 'Create project' : 'Save'}
        </Button>
      </div>
    </form>
  );
}

function DeleteProject({ project }: { project: Project }) {
  const [asking, setAsking] = useState(false);
  const remove = useDeleteProject();
  const navigate = useNavigate();
  const toast = useToast();
  return (
    <>
      <Button
        variant="ghost"
        onClick={() => {
          setAsking(true);
        }}
      >
        Delete project
      </Button>
      <Dialog
        open={asking}
        onOpenChange={setAsking}
        title={`Delete project ${project.key}?`}
        description="Its TODOs stay; they just leave the project."
        footer={
          <>
            <Button
              onClick={() => {
                setAsking(false);
              }}
            >
              Cancel
            </Button>
            <Button
              variant="danger"
              disabled={remove.isPending}
              onClick={() => {
                remove.mutate(
                  { path: { projectId: project.id } },
                  {
                    onSuccess: () => {
                      toast(`Deleted ${project.key}`);
                      void navigate({ to: '/p' });
                    },
                    onError: (error) => {
                      toast(apiErrorMessage(error, 'Couldn’t delete it.'));
                    },
                  },
                );
              }}
            >
              Delete project
            </Button>
          </>
        }
      />
    </>
  );
}

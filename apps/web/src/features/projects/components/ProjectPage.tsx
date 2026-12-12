import { getProjectOptions } from '@duet-lite/contract/react-query';
import type { Project, ProjectStatus } from '@duet-lite/contract/types';
import { projectStatusLook } from '@duet-lite/design-system';
import { useQuery } from '@tanstack/react-query';
import { Link, useParams } from '@tanstack/react-router';
import { Settings } from 'lucide-react';
import { useState } from 'react';
import {
  Button,
  LoadError,
  Loading,
  Markdown,
  Select,
  useToast,
} from '../../../components/ui/index.ts';
import { apiErrorMessage, isNotFound, retryUnlessNotFound } from '../../../lib/apiError.ts';
import { useUpdateProject } from '../hooks/useProjectChanges.ts';
import { ProjectKey, ProjectProgress } from './bits.tsx';
import { PromptButtons } from '../../prompts/index.ts';
import { ContextFiles } from './ContextFiles.tsx';
import { ProjectForm } from './ProjectForm.tsx';
import { ProjectTasks } from './ProjectTasks.tsx';

const frame = 'mx-auto max-w-4xl px-8 py-6';

/** `#/p/3`: a project's brief, context folder and TODOs, or its settings while they're open. */
export function ProjectPage() {
  const { projectId = '' } = useParams({ strict: false });
  const id = Number(projectId);
  const project = useQuery({
    ...getProjectOptions({ path: { projectId: id } }),
    enabled: id > 0,
    retry: retryUnlessNotFound,
  });
  // Settings open in place, as today; leaving the page closes them.
  const [editing, setEditing] = useState<number | null>(null);

  if (!(id > 0) || (project.isError && isNotFound(project.error)))
    return (
      <div className={frame}>
        <h1 className="text-2xl">Project not found</h1>
        <p className="mt-2 text-sm text-body">
          It may have been deleted.{' '}
          <Link to="/p" className="text-link underline decoration-accent-300 underline-offset-2">
            See all projects
          </Link>
        </p>
      </div>
    );
  if (project.isPending)
    return (
      <div className={frame}>
        <h1 className="text-2xl">Project</h1>
        <Loading>Loading the project…</Loading>
      </div>
    );
  if (project.isError)
    return (
      <div className={frame}>
        <h1 className="text-2xl">Project</h1>
        <LoadError
          error={project.error}
          what="Couldn’t load the project."
          onRetry={() => void project.refetch()}
        />
      </div>
    );
  if (editing === id)
    return (
      <div className={frame}>
        <ProjectForm
          project={project.data}
          onDone={() => {
            setEditing(null);
          }}
        />
      </div>
    );
  return (
    <ProjectView
      project={project.data}
      onSettings={() => {
        setEditing(id);
      }}
    />
  );
}

function ProjectView({ project, onSettings }: { project: Project; onSettings: () => void }) {
  const update = useUpdateProject();
  const toast = useToast();
  const setStatus = (status: ProjectStatus) => {
    update.mutate(
      { path: { projectId: project.id }, body: { status } },
      {
        onError: (error) => {
          toast(apiErrorMessage(error, 'Couldn’t change the status.'));
        },
      },
    );
  };
  return (
    <div className={frame}>
      <div className="flex flex-wrap items-center gap-3">
        <ProjectKey value={project.key} large />
        <h1 className="min-w-0 flex-1 text-2xl">{project.title}</h1>
        <div className="w-32">
          <Select
            size="sm"
            aria-label="Status"
            value={project.status}
            disabled={update.isPending}
            onChange={(event) => {
              setStatus(event.target.value as ProjectStatus);
            }}
          >
            {(Object.keys(projectStatusLook) as ProjectStatus[]).map((status) => (
              <option key={status} value={status}>
                {projectStatusLook[status].label}
              </option>
            ))}
          </Select>
        </div>
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 text-sm text-muted">
        <ProjectProgress counts={project.counts} />
        {project.cwd && (
          <span>
            Claude works in <code className="font-mono text-xs text-body">{project.cwd}</code>
          </span>
        )}
        <Button variant="ghost" size="sm" className="ml-auto" onClick={onSettings}>
          <Settings aria-hidden /> Settings
        </Button>
      </div>
      {/* Today's new-TODO actions, which make the TODO in this project. */}
      <div className="mt-3">
        <PromptButtons place="new-task" projectId={project.id} />
      </div>
      {project.brief ? (
        <Markdown className="mt-4">{project.brief}</Markdown>
      ) : (
        <p className="mt-4 text-sm text-muted">
          No brief yet. Add the goal, deadline, people and links: Claude reads it on every TODO in
          this project.
        </p>
      )}
      <ContextFiles project={project} onSettings={onSettings} />
      <ProjectTasks project={project} />
    </div>
  );
}

import { projectStatusLook, runStatusLook } from '@duet-lite/design-system';
import { listProjectsOptions } from '@duet-lite/contract/react-query';
import type { Project } from '@duet-lite/contract/types';
import { useQuery } from '@tanstack/react-query';
import { Link, useParams } from '@tanstack/react-router';
import { Plus } from 'lucide-react';
import { Badge, buttonVariants, LoadError, Loading } from '../../../components/ui/index.ts';
import { ProjectKey, ProjectProgress, UnreadCount } from './bits.tsx';

const order = { active: 0, paused: 1, done: 2 } satisfies Record<Project['status'], number>;

/** Active first, then paused, then done; within each, the most recently changed first. */
const sortProjects = (projects: Project[]) =>
  projects
    .slice()
    .sort((a, b) => order[a.status] - order[b.status] || b.updatedAt.localeCompare(a.updatedAt));

/** The sidebar's list on Projects, as today's: each with its key, counts, progress and unread. */
export function ProjectList() {
  const projects = useQuery(listProjectsOptions());
  const { projectId } = useParams({ strict: false });
  return (
    <div className="flex flex-col gap-1 p-2">
      <Link to="/p/new" className={buttonVariants({ size: 'sm', className: 'mb-1 self-start' })}>
        <Plus aria-hidden /> New project
      </Link>
      {projects.isPending ? (
        <Loading className="px-2">Loading projects…</Loading>
      ) : projects.isError ? (
        <LoadError
          className="px-2"
          error={projects.error}
          what="Couldn’t load the projects."
          onRetry={() => void projects.refetch()}
        />
      ) : projects.data.length === 0 ? (
        <p className="px-2 py-4 text-sm text-muted">
          No projects yet.
          <br />
          Projects group TODOs for a larger body of work.
        </p>
      ) : (
        <ul aria-label="Projects" className="flex flex-col gap-0.5">
          {sortProjects(projects.data).map((project) => (
            <li key={project.id}>
              <ProjectItem project={project} isCurrent={String(project.id) === projectId} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function ProjectItem({ project, isCurrent }: { project: Project; isCurrent: boolean }) {
  const { counts, status } = project;
  const running = runStatusLook.running;
  return (
    <Link
      to="/p/$projectId"
      params={{ projectId: String(project.id) }}
      aria-current={isCurrent ? 'page' : undefined}
      className="flex flex-col gap-1 rounded-md px-2 py-2 outline-none [transition:var(--transition-control)] hover:bg-paper-0 focus-visible:ring-3 focus-visible:ring-focus aria-[current=page]:bg-paper-0 aria-[current=page]:shadow-sm"
    >
      <span className="flex items-center gap-2">
        <ProjectKey value={project.key} />
        <span
          className={`min-w-0 truncate text-sm ${status === 'active' ? 'text-strong' : 'text-muted'} ${counts.unread ? 'font-semibold' : ''}`}
        >
          {project.title}
        </span>
        <UnreadCount count={counts.unread} label={`${counts.unread} unread`} />
      </span>
      <span className="flex flex-wrap items-center gap-2">
        {counts.running > 0 && (
          <Badge tone={running.tone} dot={running.dot}>
            {running.label}
          </Badge>
        )}
        <ProjectProgress counts={counts} decorative />
        {status !== 'active' && (
          <Badge tone={projectStatusLook[status].tone}>{projectStatusLook[status].label}</Badge>
        )}
      </span>
    </Link>
  );
}

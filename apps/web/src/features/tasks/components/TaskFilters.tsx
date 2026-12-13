import type { Project, TaskStatus } from '@duet-lite/contract/types';
import { taskStatusLook } from '@duet-lite/design-system';
import { Search } from 'lucide-react';
import { useRef } from 'react';
import { Input, Select } from '../../../components/ui/index.ts';
import { cn } from '../../../lib/cn.ts';
import { useCommand } from '../../../lib/commands.ts';
import type { Filters, StatusFilter } from '../taskGroups.ts';

const statuses = Object.keys(taskStatusLook) as TaskStatus[];

interface TaskFiltersProps {
  filters: Filters;
  onChange: (filters: Filters) => void;
  projects: readonly Project[];
  totals: { unread: number; questions: number };
}

/** Above the list, as today: the text filter, the project picker and the status chips. */
export function TaskFilters({ filters, onChange, projects, totals }: TaskFiltersProps) {
  const text = useRef<HTMLInputElement>(null);
  // `/`, from the app's keymap.
  useCommand('filter', () => {
    text.current?.focus();
  });
  const chips: [StatusFilter, string][] = [
    ['active', 'Active'],
    ['unread', totals.unread ? `Unread ${totals.unread}` : 'Unread'],
    ['questions', totals.questions ? `Questions ${totals.questions}` : 'Questions'],
    ['all', 'All'],
    ...statuses.map((status): [StatusFilter, string] => [status, taskStatusLook[status].label]),
  ];
  // Done projects drop out of the picker, unless it's the one picked.
  const pickable = projects.filter(
    (project) => project.status !== 'done' || project.id === filters.project,
  );
  return (
    <div className="flex flex-col gap-2 border-b border-border p-2.5">
      <div className="flex gap-1.5">
        <div className="min-w-0 flex-1">
          <Input
            ref={text}
            type="search"
            size="sm"
            aria-label="Filter TODOs"
            placeholder="Filter TODOs…"
            autoComplete="off"
            leading={<Search />}
            value={filters.text}
            onChange={(event) => {
              onChange({ ...filters, text: event.target.value });
            }}
          />
        </div>
        <Select
          size="sm"
          aria-label="Project"
          className="max-w-36"
          value={String(filters.project)}
          onChange={(event) => {
            const { value } = event.target;
            onChange({
              ...filters,
              project: value === 'all' || value === 'none' ? value : Number(value),
            });
          }}
        >
          <option value="all">All projects</option>
          <option value="none">No project</option>
          {pickable.map((project) => (
            <option key={project.id} value={project.id}>
              {project.key} · {project.title}
            </option>
          ))}
        </Select>
      </div>
      {/* One of several, so native radios: arrow keys move between them. Styled as today's chips. */}
      <fieldset className="m-0 flex flex-wrap gap-1 border-0 p-0">
        <legend className="sr-only">Show</legend>
        {chips.map(([value, label]) => (
          <label
            key={value}
            className={cn(
              'inline-flex h-6 cursor-pointer items-center rounded-full border px-2.5 text-xs',
              '[transition:var(--transition-control)] has-focus-visible:ring-3 has-focus-visible:ring-focus',
              filters.status === value
                ? 'border-accent-300 bg-accent-100 text-accent-600'
                : 'border-border bg-card text-body hover:border-border-strong hover:bg-paper-1',
            )}
          >
            <input
              type="radio"
              name="task-status-filter"
              className="sr-only"
              value={value}
              checked={filters.status === value}
              onChange={() => {
                onChange({ ...filters, status: value });
              }}
            />
            {label}
          </label>
        ))}
      </fieldset>
    </div>
  );
}

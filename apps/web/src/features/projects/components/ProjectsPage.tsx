import { Link } from '@tanstack/react-router';
import { buttonVariants } from '../../../components/ui/index.ts';

/** `#/p`: what projects are for, as today's welcome. The list is in the sidebar. */
export function ProjectsPage() {
  return (
    <div className="mx-auto max-w-4xl px-8 py-6">
      <h1 className="text-2xl">Projects</h1>
      <p className="mt-3 text-sm text-body">
        Group TODOs for a larger body of work: a renewal, a launch, a hire.
      </p>
      <ul className="mt-3 flex list-disc flex-col gap-1.5 pl-5 text-sm text-body">
        <li>
          Each project gets a short key (like <code className="font-mono">ACME</code>) shown on its
          TODOs.
        </li>
        <li>
          The project <strong>brief</strong> goes to Claude on every TODO in the project, with the
          list of its other TODOs, so it works with the bigger picture.
        </li>
        <li>
          Follow-ups Claude adds stay in the project. Prompts run from a project page land in it.
        </li>
        <li>
          A <strong>context folder</strong> gives Claude your notes, specs and past work on every
          TODO in the project.
        </li>
      </ul>
      <Link to="/p/new" className={buttonVariants({ variant: 'primary', className: 'mt-5' })}>
        New project
      </Link>
    </div>
  );
}

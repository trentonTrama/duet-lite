import { Link } from '@tanstack/react-router';
import { buttonVariants } from '../../../components/ui/index.ts';

/** `#/s`: what schedules are for, as today's welcome. The list is in the sidebar. */
export function SchedulesPage() {
  return (
    <div className="mx-auto max-w-4xl px-8 py-6">
      <h1 className="text-2xl">Scheduled tasks</h1>
      <p className="mt-3 text-sm text-body">
        Run a prompt automatically: a morning digest, a weekly report, a check every hour.
      </p>
      <ul className="mt-3 flex list-disc flex-col gap-1.5 pl-5 text-sm text-body">
        <li>
          Each run either creates a new TODO or posts into an existing conversation, so Claude’s
          answer, artifacts and links land where you can find them.
        </li>
        <li>
          Use <strong>Run now</strong> any time to run it by hand.
        </li>
        <li>
          Runs follow the same drafts-only rules: Claude prepares Slack, Jira and email drafts, and
          never sends.
        </li>
        <li>
          Schedules only fire while duet-lite is running. A run missed while it was closed happens
          once when it starts again.
        </li>
      </ul>
      <Link to="/s/new" className={buttonVariants({ variant: 'primary', className: 'mt-5' })}>
        New schedule
      </Link>
    </div>
  );
}

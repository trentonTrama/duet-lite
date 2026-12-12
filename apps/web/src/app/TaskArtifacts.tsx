import { useParams } from '@tanstack/react-router';
import { Approvals, Artifacts, Links } from '../features/artifacts/index.ts';
import { NotFound, Page } from './Page.tsx';

// A path's parts are encoded one by one, so a name with a folder keeps its slashes: `#/t/3/a/notes/a.md`.
const encodeName = (name: string) => name.split('/').map(encodeURIComponent).join('/');

/**
 * A TODO's artifacts, at today's `#/t/3/artifacts` and `#/t/3/a/report.md`, until the TODO page
 * (#43) puts them under its tab.
 */
export function TaskArtifacts() {
  const params: { taskId?: string; _splat?: string } = useParams({ strict: false });
  const taskId = Number(params.taskId);
  const name = params._splat ? params._splat : null;
  if (!/^\d+$/.test(params.taskId ?? '')) return <NotFound />;
  return (
    <Page title={`TODO #${String(params.taskId)}`}>
      <div className="mt-4">
        <Artifacts
          owner={{ taskId }}
          name={name}
          href={(open) =>
            open === null
              ? `#/t/${String(taskId)}/artifacts`
              : `#/t/${String(taskId)}/a/${encodeName(open)}`
          }
        />
      </div>
    </Page>
  );
}

/** A TODO's links, at today's `#/t/3/links`, until the TODO page (#43) puts them under its tab. */
export function TaskLinks() {
  const params: { taskId?: string } = useParams({ strict: false });
  if (!/^\d+$/.test(params.taskId ?? '')) return <NotFound />;
  const taskId = Number(params.taskId);
  return (
    <Page title={`TODO #${String(taskId)}`}>
      <div className="mt-4">
        <Links
          owner={{ taskId }}
          artifactHref={(name) => `#/t/${String(taskId)}/a/${encodeName(name)}`}
        />
      </div>
    </Page>
  );
}

/** A TODO's approvals, at today's `#/t/3/approvals`, until the TODO page (#43) puts them under its tab. */
export function TaskApprovals() {
  const params: { taskId?: string } = useParams({ strict: false });
  if (!/^\d+$/.test(params.taskId ?? '')) return <NotFound />;
  const taskId = Number(params.taskId);
  return (
    <Page title={`TODO #${String(taskId)}`}>
      <div className="mt-4">
        <Approvals owner={{ taskId }} />
      </div>
    </Page>
  );
}

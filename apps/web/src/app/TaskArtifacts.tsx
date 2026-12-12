import { useParams } from '@tanstack/react-router';
import { Artifacts } from '../features/artifacts/index.ts';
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

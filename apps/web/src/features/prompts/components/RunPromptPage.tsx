import { getPromptOptions } from '@duet-lite/contract/react-query';
import type { Prompt } from '@duet-lite/contract/types';
import { useQuery } from '@tanstack/react-query';
import { Link, useNavigate, useParams } from '@tanstack/react-router';
import { useEffect, useRef } from 'react';
import { Button, LoadError, Loading } from '../../../components/ui/index.ts';
import { isNotFound, retryUnlessNotFound } from '../../../lib/apiError.ts';
import { useStartPrompt } from './AskFirst.tsx';

const frame = 'mx-auto max-w-4xl px-8 py-6';
const link = 'text-link underline decoration-accent-300 underline-offset-2';

/**
 * `#/run/1`: runs a "new TODO" prompt, as the menu bar's prompts do today. One that asks first
 * opens its question; one that doesn't makes its TODO at once. Either way the TODO opens in this
 * page's place, so Back never comes here to run it again, and Cancel goes to the TODOs.
 */
export function RunPromptPage() {
  const { promptId = '' } = useParams({ strict: false });
  const id = Number(promptId);
  const prompt = useQuery({
    ...getPromptOptions({ path: { promptId: id } }),
    enabled: id > 0,
    retry: retryUnlessNotFound,
  });
  if (!(id > 0) || (prompt.isError && isNotFound(prompt.error)))
    return (
      <div className={frame}>
        <h1 className="text-2xl">Prompt not found</h1>
        <p className="mt-2 text-sm text-body">
          It may have been deleted.{' '}
          <Link to="/prompts" className={link}>
            See all prompts
          </Link>
        </p>
      </div>
    );
  if (prompt.isPending)
    return (
      <div className={frame}>
        <h1 className="text-2xl">Prompt</h1>
        <Loading>Loading the prompt…</Loading>
      </div>
    );
  if (prompt.isError)
    return (
      <div className={frame}>
        <h1 className="text-2xl">Prompt</h1>
        <LoadError
          error={prompt.error}
          what="Couldn’t load the prompt."
          onRetry={() => void prompt.refetch()}
        />
      </div>
    );
  return <RunPrompt prompt={prompt.data} />;
}

function RunPrompt({ prompt }: { prompt: Prompt }) {
  const navigate = useNavigate();
  const { start, dialog, isPending, isError } = useStartPrompt({ replace: true }, () => {
    void navigate({ to: '/', replace: true });
  });
  // Once: a page that's shown again, or React running effects twice, mustn't make a second TODO.
  const started = useRef(false);
  const runsHere = prompt.place === 'new-task';
  useEffect(() => {
    if (started.current || !runsHere) return;
    started.current = true;
    start(prompt);
  });
  return (
    <div className={frame}>
      <h1 className="text-2xl">
        <span aria-hidden>{prompt.icon} </span>
        {prompt.title}
      </h1>
      {!runsHere ? (
        <p className="mt-2 text-sm text-body">
          This prompt runs on a TODO: open one and choose it there.{' '}
          <Link to="/" className={link}>
            Go to your TODOs
          </Link>
        </p>
      ) : isError ? (
        <div className="mt-2 flex items-center gap-3 text-sm text-body">
          Couldn’t make the TODO.
          <Button
            size="sm"
            onClick={() => {
              start(prompt);
            }}
          >
            Try again
          </Button>
        </div>
      ) : (
        (isPending || !prompt.question) && <Loading>Making a new TODO…</Loading>
      )}
      {dialog}
    </div>
  );
}

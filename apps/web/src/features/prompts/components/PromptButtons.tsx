import { listPromptsOptions } from '@duet-lite/contract/react-query';
import type { PromptPlace } from '@duet-lite/contract/types';
import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { Plus } from 'lucide-react';
import { Button, buttonVariants } from '../../../components/ui/index.ts';
import { useStartPrompt } from './AskFirst.tsx';

type Props =
  | { place: 'new-task'; projectId?: number }
  | { place: 'task'; taskId: number; isRunning?: boolean };

/**
 * A row of today's action buttons: the prompts that make a new TODO (in the project, on a
 * project's page), or the ones that post into the open TODO. ＋ goes to the prompts page.
 * Nothing shows while they load, or if they can't, as today: the buttons are a shortcut.
 */
export function PromptButtons(props: Props) {
  const prompts = useQuery(listPromptsOptions());
  const { start, dialog, isPending } = useStartPrompt(
    props.place === 'task' ? { taskId: props.taskId } : { projectId: props.projectId },
  );
  const place: PromptPlace = props.place;
  const queued = props.place === 'task' && props.isRunning;
  const list = prompts.data?.filter((prompt) => prompt.place === place) ?? [];
  return (
    <div role="group" aria-label="Prompts" className="flex flex-wrap items-center gap-1.5">
      {list.map((prompt) => (
        <Button
          key={prompt.id}
          size="sm"
          variant="ghost"
          disabled={isPending}
          title={
            queued
              ? 'Queued behind the current run'
              : prompt.question
                ? `${prompt.title}: asks for details first`
                : undefined
          }
          onClick={() => {
            start(prompt);
          }}
        >
          <span aria-hidden>{prompt.icon}</span> {prompt.title}
        </Button>
      ))}
      <Link
        to="/prompts"
        aria-label="Add or edit prompts"
        title="Add or edit prompts"
        className={buttonVariants({ size: 'sm', variant: 'ghost' })}
      >
        <Plus aria-hidden />
      </Link>
      {dialog}
    </div>
  );
}

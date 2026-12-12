import type { Prompt } from '@duet-lite/contract/types';
import { useState, type ReactNode } from 'react';
import { Button, Dialog, Textarea } from '../../../components/ui/index.ts';
import { useRunPrompt, type RunPlace } from '../hooks/useRunPrompt.ts';

/**
 * Starts prompts as today: one that asks first opens its question, and runs once answered (an
 * empty answer is fine); one that doesn't runs at once. Render `dialog` once, wherever the buttons
 * that call `start` are.
 */
export function useStartPrompt(place: RunPlace) {
  const { run, isPending } = useRunPrompt();
  const [asking, setAsking] = useState<Prompt | null>(null);
  const start = (prompt: Prompt) => {
    if (prompt.question) setAsking(prompt);
    else run(prompt, '', place);
  };
  const dialog: ReactNode = (
    <AskFirst
      prompt={asking}
      taskId={place.taskId}
      onRun={(answer) => {
        if (asking) run(asking, answer, place);
        setAsking(null);
      }}
      onClose={() => {
        setAsking(null);
      }}
    />
  );
  return { start, dialog, isPending };
}

type Props = {
  prompt: Prompt | null;
  taskId?: number;
  onRun: (answer: string) => void;
  onClose: () => void;
};

/** The question a prompt asks before it runs, as today's: Run, or ⌘↵. */
function AskFirst({ prompt, taskId, onRun, onClose }: Props) {
  const [answer, setAnswer] = useState('');
  const run = () => {
    onRun(answer);
    setAnswer('');
  };
  const close = () => {
    onClose();
    setAnswer('');
  };
  return (
    <Dialog
      open={prompt !== null}
      onOpenChange={(open) => {
        if (!open) close();
      }}
      title={
        <>
          {prompt?.icon && <span aria-hidden>{prompt.icon} </span>}
          {prompt?.title}
          {prompt?.place === 'task' && taskId !== undefined && (
            <span className="font-normal text-muted"> on #{taskId}</span>
          )}
        </>
      }
      footer={
        <>
          <Button onClick={close}>Cancel</Button>
          <Button variant="primary" onClick={run}>
            Run <kbd className="font-sans text-xs opacity-80">⌘↵</kbd>
          </Button>
        </>
      }
    >
      <Textarea
        aria-label={prompt?.question ?? 'Details'}
        placeholder={prompt?.question ?? undefined}
        rows={4}
        value={answer}
        onChange={(event) => {
          setAnswer(event.target.value);
        }}
        onKeyDown={(event) => {
          if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
            event.preventDefault();
            run();
          }
        }}
      />
    </Dialog>
  );
}

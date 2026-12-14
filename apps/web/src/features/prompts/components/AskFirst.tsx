import type { Prompt } from '@duet-lite/contract/types';
import { useRef, useState, type ReactNode } from 'react';
import { Button, Dialog, Dictate, stopDictation, Textarea } from '../../../components/ui/index.ts';
import { useRunPrompt, type RunPlace } from '../hooks/useRunPrompt.ts';

/**
 * Starts prompts as today: one that asks first opens its question, and runs once answered (an
 * empty answer is fine); one that doesn't runs at once. Render `dialog` once, wherever the buttons
 * that call `start` are.
 */
export function useStartPrompt(place: RunPlace, onCancel?: () => void) {
  const { run, isPending, isError } = useRunPrompt();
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
      }}
      onClose={() => {
        setAsking(null);
      }}
      onCancel={onCancel}
    />
  );
  return { start, dialog, isPending, isError };
}

type Props = {
  prompt: Prompt | null;
  taskId?: number;
  onRun: (answer: string) => void;
  onClose: () => void;
  /** Closed without running. */
  onCancel?: () => void;
};

/** The question a prompt asks before it runs, as today's: Run, or ⌘↵. */
function AskFirst({ prompt, taskId, onRun, onClose, onCancel }: Props) {
  const [answer, setAnswer] = useState('');
  // Sent once: a second press before the dialog has gone would make a second TODO or run.
  const sent = useRef(false);
  if (prompt === null) sent.current = false;
  const close = () => {
    stopDictation();
    onClose();
    setAnswer('');
  };
  const cancel = () => {
    close();
    onCancel?.();
  };
  const box = useRef<HTMLTextAreaElement>(null);
  const run = () => {
    if (sent.current) return;
    stopDictation();
    sent.current = true;
    onRun(answer);
    close();
  };
  return (
    <Dialog
      open={prompt !== null}
      onOpenChange={(open) => {
        if (!open) cancel();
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
          <Button onClick={cancel}>Cancel</Button>
          <Button variant="primary" onClick={run}>
            Run <kbd className="font-sans text-xs opacity-80">⌘↵</kbd>
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-2">
        <Textarea
          ref={box}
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
        {/* An answer can be spoken, as today. */}
        <Dictate target={box} onChange={setAnswer} labelled />
      </div>
    </Dialog>
  );
}

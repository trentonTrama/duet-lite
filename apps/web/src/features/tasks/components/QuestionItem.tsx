import type { Question, Task } from '@duet-lite/contract/types';
import { Link } from '@tanstack/react-router';
import { useRef, useState } from 'react';
import {
  Button,
  Dictate,
  Input,
  Markdown,
  stopDictation,
  useToast,
} from '../../../components/ui/index.ts';
import { useQuestionAnswer, type AnswerMode } from '../hooks/useQuestionAnswer.ts';

interface QuestionItemProps {
  question: Question;
  /** The TODO it's from. */
  task: Task;
  /** Says which TODO it's from, when that isn't the one in view. */
  labelled?: boolean;
}

/**
 * One open question, answered inline as today: an option, or a typed answer and ↵, has Claude
 * carry on; ⇧ with either applies it without telling Claude; Dismiss strikes it out.
 */
export function QuestionItem({ question, task, labelled = false }: QuestionItemProps) {
  const { answer, isPending } = useQuestionAnswer();
  const toast = useToast();
  const [typed, setTyped] = useState('');
  const input = useRef<HTMLInputElement>(null);
  const submit = async (mode: AnswerMode, given = typed) => {
    const text = mode === 'dismiss' ? '' : given.trim();
    if (mode !== 'dismiss' && !text) {
      input.current?.focus();
      toast('Type an answer');
      return;
    }
    stopDictation();
    if (await answer(question, task, mode, text)) setTyped('');
  };

  return (
    <li className="flex flex-col gap-2 border-b border-border px-3 py-2 last:border-b-0">
      <div className="flex items-baseline gap-2 text-sm text-strong">
        <span aria-hidden className="font-mono font-bold text-muted">
          ?
        </span>
        {/* Claude writes it in Markdown. */}
        <Markdown className="min-w-0 flex-1 [&_p]:m-0">{question.text}</Markdown>
        {labelled && (
          <Link
            to="/t/$taskId"
            params={{ taskId: String(task.id) }}
            title={task.title}
            className="max-w-1/3 truncate text-xs text-link underline decoration-accent-300 underline-offset-2"
          >
            #{task.id} {task.title}
          </Link>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-2 pl-5">
        {question.options.map((option) => (
          <Button
            key={option}
            size="sm"
            disabled={isPending}
            title="Answer with this (⇧-click: apply it without telling Claude)"
            onClick={(event) => void submit(event.shiftKey ? 'apply' : 'send', option)}
          >
            {option}
          </Button>
        ))}
        <Input
          ref={input}
          className="min-w-40 flex-1"
          autoComplete="off"
          aria-label={`Answer: ${question.text}`}
          placeholder={`${question.options.length ? 'Or type an answer…' : 'Type an answer…'}  ↵`}
          value={typed}
          onChange={(event) => {
            setTyped(event.target.value);
          }}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
              event.preventDefault();
              void submit(event.shiftKey ? 'apply' : 'send');
            }
          }}
        />
        {/* An answer can be spoken, as today. */}
        <Dictate target={input} onChange={setTyped} />
        <Button
          size="sm"
          disabled={isPending}
          title="Save the answer and send it to Claude (↵)"
          onClick={() => void submit('send')}
        >
          Answer
        </Button>
        <Button
          size="sm"
          disabled={isPending}
          title="Save the answer without sending it to Claude (⇧↵)"
          onClick={() => void submit('apply')}
        >
          Apply
        </Button>
        <Button
          size="sm"
          variant="ghost"
          disabled={isPending}
          title="Strike it out: not relevant, or not worth deciding"
          onClick={() => void submit('dismiss')}
        >
          Dismiss
        </Button>
      </div>
    </li>
  );
}

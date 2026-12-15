import {
  createMeetingConversationMutation,
  listMeetingConversationsOptions,
} from '@duet-lite/contract/react-query';
import type { Meeting } from '@duet-lite/contract/types';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button, useToast } from '../../../components/ui/index.ts';
import { MessageBox, Threads, type MessageKind } from '../../conversations/index.ts';
import { refresh } from '../queries.ts';
import { useNow } from '../useNow.ts';
import { SUGGESTIONS } from './suggestions.ts';
import { phase } from './when.ts';

/**
 * Every conversation about a meeting, before it and after, as a TODO's threads: Claude's work on its
 * agenda, prep and summary, comments on its agenda, and questions, each read and answered in place.
 */
export function MeetingThreads({ meeting, linked }: { meeting: Meeting; linked?: number }) {
  const conversations = useQuery(
    listMeetingConversationsOptions({ path: { meetingId: meeting.id } }),
  );
  return (
    <Threads
      id="meeting-threads"
      title="Conversations"
      conversations={conversations}
      linked={linked}
      claude
      // Nothing new is asked about a cancelled meeting, as today. What was said stays.
      newThread={(onStarted) =>
        meeting.isCancelled ? null : <NewThread meeting={meeting} onStarted={onStarted} />
      }
    />
  );
}

function NewThread({ meeting, onStarted }: { meeting: Meeting; onStarted: (id: number) => void }) {
  // Today's questions are about what was said, so they wait until it starts.
  const started = phase(meeting, useNow()) !== 'before';
  const client = useQueryClient();
  const toast = useToast();
  const start = useMutation({
    ...createMeetingConversationMutation(),
    onSuccess: (conversation) => {
      onStarted(conversation.id);
      return refresh(client, /conversations?$/i);
    },
    onError: () => {
      toast('Couldn’t start the conversation. Your message is still there.');
    },
  });
  const send = (body: string, kind: MessageKind) =>
    start
      .mutateAsync({
        path: { meetingId: meeting.id },
        body: { body, ...(kind !== 'message' && { kind }) },
      })
      .then(
        () => true,
        () => false,
      );
  return (
    <div className="flex flex-col gap-2">
      <MessageBox
        send={send}
        isSending={start.isPending}
        label="Ask about this meeting"
        sendLabel="Ask"
        claude
        // The meeting's main action is Summarize.
        primary={false}
        placeholder={
          started
            ? 'Ask about this meeting. Claude answers from the transcript…'
            : 'Ask about this meeting, e.g. what did we decide last time about pricing?'
        }
      />
      {started && (
        <div className="flex flex-wrap gap-2">
          {SUGGESTIONS.map(([label, text]) => (
            <Button
              key={label}
              size="sm"
              variant="ghost"
              disabled={start.isPending}
              onClick={() => void send(text, 'message')}
            >
              {label}
            </Button>
          ))}
        </div>
      )}
    </div>
  );
}

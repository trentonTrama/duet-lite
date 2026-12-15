import {
  createMeetingConversationMutation,
  listMeetingConversationsOptions,
} from '@duet-lite/contract/react-query';
import type { Meeting } from '@duet-lite/contract/types';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button, useToast } from '../../../components/ui/index.ts';
import { MessageBox, Threads, type MessageKind } from '../../conversations/index.ts';
import { refresh } from '../queries.ts';
import { SUGGESTIONS } from './suggestions.ts';

/**
 * Every conversation about a meeting that's over, as a TODO's threads: what Claude did, comments
 * on its agenda, and questions about it, each read and answered in place.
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
        meeting.isCancelled ? null : <NewThread meetingId={meeting.id} onStarted={onStarted} />
      }
    />
  );
}

function NewThread({
  meetingId,
  onStarted,
}: {
  meetingId: number;
  onStarted: (id: number) => void;
}) {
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
      .mutateAsync({ path: { meetingId }, body: { body, ...(kind !== 'message' && { kind }) } })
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
        placeholder="Ask about this meeting. Claude answers from the transcript…"
      />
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
    </div>
  );
}

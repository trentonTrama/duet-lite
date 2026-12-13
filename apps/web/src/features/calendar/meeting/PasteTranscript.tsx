import { createMeetingDocumentMutation } from '@duet-lite/contract/react-query';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ClipboardPaste } from 'lucide-react';
import { useRef, useState, type SyntheticEvent } from 'react';
import {
  Button,
  Dialog,
  Dictate,
  Field,
  stopDictation,
  Textarea,
  useToast,
} from '../../../components/ui/index.ts';
import { refresh } from '../queries.ts';
import { problem } from '../useSync.ts';
import { useMeetingRun } from './useMeetingRun.ts';

// A name of its own each time, to the second, so pasting again doesn't meet the last one (a 409).
const pastedName = (now: Date) =>
  `pasted-${now.toISOString().slice(0, 19).replace(/[-:]/g, '').replace('T', '-')}.md`;

/**
 * Today's **Paste transcript or notes**: the text goes in as the meeting's transcript, then
 * Claude summarizes it, as the spec says to give Claude a transcript the user pasted.
 */
export function PasteTranscript({ meetingId }: { meetingId: number }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button
        size="sm"
        variant="ghost"
        onClick={() => {
          setOpen(true);
        }}
      >
        <ClipboardPaste aria-hidden />
        Paste transcript or notes
      </Button>
      {/* Mounted only while open, so each opening starts empty. */}
      {open && (
        <PasteDialog
          meetingId={meetingId}
          onClose={() => {
            setOpen(false);
          }}
        />
      )}
    </>
  );
}

function PasteDialog({ meetingId, onClose }: { meetingId: number; onClose: () => void }) {
  const [text, setText] = useState('');
  const box = useRef<HTMLTextAreaElement>(null);
  const [tried, setTried] = useState(false);
  const client = useQueryClient();
  const toast = useToast();
  const run = useMeetingRun();
  const add = useMutation({
    ...createMeetingDocumentMutation(),
    onSuccess: async () => {
      await refresh(client, /documents?$/i);
      run.mutate({ path: { meetingId }, body: { kind: 'summary' } });
      onClose();
    },
    onError: (error) => {
      toast(problem(error));
    },
  });
  const empty = !text.trim();
  const submit = (event: SyntheticEvent) => {
    event.preventDefault();
    setTried(true);
    if (empty) return;
    stopDictation();
    add.mutate({
      path: { meetingId },
      body: { kind: 'transcript', name: pastedName(new Date()), content: text },
    });
  };
  return (
    <Dialog
      open
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
      title="Paste the transcript or your notes"
      description="A .vtt caption file is fine. Claude cleans it up, summarizes it and lists the action items."
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" type="submit" form="paste-transcript" disabled={add.isPending}>
            Summarize
          </Button>
        </>
      }
    >
      <form id="paste-transcript" noValidate onSubmit={submit}>
        <Field
          label="Transcript or notes"
          required
          error={tried && empty ? 'Paste or type something first' : undefined}
        >
          <Textarea
            ref={box}
            rows={14}
            value={text}
            placeholder="Paste a transcript, or type your notes…"
            onChange={(event) => {
              setText(event.target.value);
            }}
          />
        </Field>
        {/* Notes can be spoken, as today. */}
        <Dictate target={box} onChange={setText} labelled />
      </form>
    </Dialog>
  );
}

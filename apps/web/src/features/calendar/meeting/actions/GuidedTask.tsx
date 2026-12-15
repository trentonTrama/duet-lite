import type { ActionItem } from '@duet-lite/contract/types';
import { useEffect, useRef } from 'react';
import {
  Button,
  Dialog,
  Dictate,
  Field,
  stopDictation,
  Textarea,
} from '../../../../components/ui/index.ts';

/**
 * Makes an action item's TODO with some guidance for Claude. The row keeps the text, so closing this,
 * or a TODO that couldn't be made, doesn't lose it. Closed with `open`, not by removing it: that's what puts
 * focus back on the button that opened it.
 */
export function GuidedTask({
  open,
  item,
  guidance,
  onGuidance,
  pending,
  onMake,
  onClose,
}: {
  open: boolean;
  item: ActionItem;
  guidance: string;
  onGuidance: (guidance: string) => void;
  pending: boolean;
  onMake: () => void;
  onClose: () => void;
}) {
  const box = useRef<HTMLTextAreaElement>(null);
  // Typing starts in the box: Chrome would focus the dialog's scrolling body.
  useEffect(() => {
    if (open) box.current?.focus();
  }, [open]);
  const make = () => {
    if (pending) return;
    stopDictation();
    onMake();
  };
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
      title="Make a TODO with guidance"
      description={item.title}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" disabled={pending} onClick={make}>
            Make a TODO <kbd className="font-mono text-2xs opacity-80">⌘↵</kbd>
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-2">
        <Field label="Guidance for Claude" hint="Optional: Claude reads it before it starts">
          <Textarea
            ref={box}
            rows={5}
            placeholder="How to approach it, what to check first, who to ask… (Markdown)"
            value={guidance}
            onChange={(event) => {
              onGuidance(event.target.value);
            }}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
                event.preventDefault();
                // Holding the keys down mustn't make a second TODO.
                if (!event.repeat) make();
              }
            }}
          />
        </Field>
        <Dictate target={box} onChange={onGuidance} labelled />
      </div>
    </Dialog>
  );
}

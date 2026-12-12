import { useState } from 'react';
import { Button, Dialog, Field, Input } from '../components/ui/index.ts';
import { GallerySection } from './GallerySection.tsx';

// A dialog, for the `#/ui` page. The examples are invented.
export function OverlaysGallery() {
  const [open, setOpen] = useState(false);
  const close = () => {
    setOpen(false);
  };
  return (
    <GallerySection title="Overlays">
      <Button
        onClick={() => {
          setOpen(true);
        }}
      >
        Rename TODO
      </Button>
      <Dialog
        open={open}
        onOpenChange={setOpen}
        title="Rename TODO"
        description="The new title shows in the sidebar."
        footer={
          <>
            <Button variant="ghost" onClick={close}>
              Cancel
            </Button>
            <Button variant="primary" onClick={close}>
              Save
            </Button>
          </>
        }
      >
        <Field label="Title">
          <Input defaultValue="Plan the spring workshop" />
        </Field>
      </Dialog>
    </GallerySection>
  );
}

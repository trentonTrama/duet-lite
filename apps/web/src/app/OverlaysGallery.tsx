import { Archive, Ellipsis, MailOpen, Trash2 } from 'lucide-react';
import { useState } from 'react';
import {
  Button,
  Dialog,
  Field,
  IconButton,
  Input,
  Menu,
  MenuItem,
  MenuSeparator,
  useToast,
} from '../components/ui/index.ts';
import { GallerySection } from './GallerySection.tsx';

// A dialog and a menu, for the `#/ui` page. The examples are invented.
export function OverlaysGallery() {
  const [open, setOpen] = useState(false);
  const [last, setLast] = useState('Nothing yet');
  const toast = useToast();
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
            {/* Fails, to show a toast over an open dialog. */}
            <Button
              variant="primary"
              onClick={() => {
                toast('Can’t save: the server isn’t answering');
              }}
            >
              Save
            </Button>
          </>
        }
      >
        <Field label="Title">
          <Input defaultValue="Plan the spring workshop" />
        </Field>
      </Dialog>
      <Menu
        align="end"
        trigger={(props) => (
          <IconButton label="More actions" variant="outline" {...props}>
            <Ellipsis />
          </IconButton>
        )}
      >
        <MenuItem
          onSelect={() => {
            setLast('Marked unread');
          }}
        >
          <MailOpen /> Mark unread
        </MenuItem>
        <MenuItem
          onSelect={() => {
            setLast('Archived');
          }}
        >
          <Archive /> Archive
        </MenuItem>
        <MenuItem disabled onSelect={() => undefined}>
          Move to project
        </MenuItem>
        <MenuSeparator />
        <MenuItem
          tone="danger"
          onSelect={() => {
            setLast('Deleted');
          }}
        >
          <Trash2 /> Delete
        </MenuItem>
      </Menu>
      <p className="font-mono text-2xs tracking-caps text-muted uppercase">Last: {last}</p>
    </GallerySection>
  );
}

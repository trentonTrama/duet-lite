import { ArrowLeft, ArrowRight } from 'lucide-react';
import { Button, IconButton, Tooltip, useToast } from '../components/ui/index.ts';
import { GallerySection } from './GallerySection.tsx';

// Tooltips and a toast, for the `#/ui` page. The examples are invented.
export function HintsGallery() {
  const toast = useToast();
  return (
    <GallerySection title="Hints and notes">
      <Tooltip content="Back (⌘[)">
        <IconButton label="Back" variant="outline">
          <ArrowLeft />
        </IconButton>
      </Tooltip>
      <Tooltip content="Forward (⌘])">
        <IconButton label="Forward" variant="outline">
          <ArrowRight />
        </IconButton>
      </Tooltip>
      <Button
        onClick={() => {
          toast('Marked unread');
        }}
      >
        Show a toast
      </Button>
    </GallerySection>
  );
}

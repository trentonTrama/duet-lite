import { useState } from 'react';
import { Checkbox, Radio, RadioGroup, Switch } from '../components/ui/index.ts';
import { GallerySection } from './GallerySection.tsx';

// Checkboxes, radios and switches in their states, for the `#/ui` page. The examples are invented.
export function ChoicesGallery() {
  const [reply, setReply] = useState('draft');
  return (
    <GallerySection title="Choices">
      <div className="flex flex-col gap-3">
        <Checkbox label="Remind me tomorrow" defaultChecked />
        <Checkbox label="Every TODO" description="3 of 5 selected" indeterminate />
        <Checkbox label="Archived" disabled />
      </div>
      <RadioGroup legend="When it finishes" name="reply" value={reply} onValueChange={setReply}>
        <Radio value="draft" label="Leave a draft" description="Nothing is sent" />
        <Radio value="notify" label="Notify me" />
        <Radio value="nothing" label="Do nothing" disabled />
      </RadioGroup>
      <div className="flex flex-col gap-3">
        <Switch label="Notifications" defaultChecked />
        <Switch label="Compact rows" size="sm" />
        <Switch label="Sync plans" disabled />
      </div>
    </GallerySection>
  );
}

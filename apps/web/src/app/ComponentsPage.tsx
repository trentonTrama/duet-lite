import { runStatusLook } from '@duet-lite/design-system';
import { Pencil, Plus, Send, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { Badge, Button, Card, IconButton, Tag, ToggleTag } from '../components/ui/index.ts';
import { GallerySection as Section } from './GallerySection.tsx';
import { ChoicesGallery } from './ChoicesGallery.tsx';
import { InputsGallery } from './InputsGallery.tsx';
import { OverlaysGallery } from './OverlaysGallery.tsx';
import { HintsGallery } from './HintsGallery.tsx';
import { TabsGallery } from './TabsGallery.tsx';
import { MarkdownGallery } from './MarkdownGallery.tsx';

// Every shared component in each of its variants, to check the look in one place. Until the
// layout lands it's reached at `#/ui`.
export function ComponentsPage() {
  const [tags, setTags] = useState(() => new Set(['Design']));
  const toggle = (tag: string) => {
    setTags((current) => {
      const next = new Set(current);
      if (!next.delete(tag)) next.add(tag);
      return next;
    });
  };
  return (
    <main className="mx-auto max-w-3xl p-8">
      <h1 className="text-3xl">Components</h1>
      <Section title="Buttons">
        <Button variant="primary">
          <Send /> Send
        </Button>
        <Button>Secondary</Button>
        <Button variant="ghost">Ghost</Button>
        <Button variant="danger">Delete</Button>
        <Button disabled>Disabled</Button>
      </Section>
      <Section title="Links">
        <p className="text-md text-body">
          Can’t reach the API. <Button variant="link">Try again</Button> or check the server.
        </p>
      </Section>
      <Section title="Sizes">
        <Button size="sm">Small</Button>
        <Button size="md">Medium</Button>
        <Button size="lg">Large</Button>
      </Section>
      <Section title="Icon buttons">
        <IconButton label="Add" variant="ghost">
          <Plus />
        </IconButton>
        <IconButton label="Edit" variant="outline">
          <Pencil />
        </IconButton>
        <IconButton label="Delete" variant="solid">
          <Trash2 />
        </IconButton>
        <IconButton label="Add" size="sm" variant="outline">
          <Plus />
        </IconButton>
      </Section>
      <Section title="Badges">
        {Object.entries(runStatusLook).map(([status, { tone, label, dot }]) => (
          <Badge key={status} tone={tone} dot={dot}>
            {label}
          </Badge>
        ))}
      </Section>
      <Section title="Tags">
        {['Design', 'Backend', 'Meeting'].map((tag) => (
          <ToggleTag
            key={tag}
            selected={tags.has(tag)}
            onClick={() => {
              toggle(tag);
            }}
          >
            {tag}
          </ToggleTag>
        ))}
        <Tag>Shown only</Tag>
      </Section>
      <Section title="Cards">
        {(['default', 'sunk', 'outlined', 'flat'] as const).map((variant) => (
          <Card key={variant} variant={variant} className="w-40">
            <p className="text-sm text-strong capitalize">{variant}</p>
            <p className="mt-1 text-xs text-body">A short line of body text.</p>
          </Card>
        ))}
      </Section>
      <InputsGallery />
      <ChoicesGallery />
      <OverlaysGallery />
      <HintsGallery />
      <TabsGallery />
      <MarkdownGallery />
    </main>
  );
}

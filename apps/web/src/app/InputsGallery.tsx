import { Lock, Search } from 'lucide-react';
import { Field, Input, Select, Textarea } from '../components/ui/index.ts';
import { GallerySection } from './GallerySection.tsx';

// The text fields in their states, for the `#/ui` page. The examples are invented.
export function InputsGallery() {
  return (
    <GallerySection title="Fields">
      <div className="grid w-full grid-cols-2 gap-4">
        <Field label="Title" hint="Shown in the sidebar" required>
          <Input placeholder="Plan the spring workshop" />
        </Field>
        <Field label="Working folder" error="That folder doesn’t exist">
          <Input defaultValue="~/projects/workshop" className="font-mono" />
        </Field>
        <Field label="Search">
          <Input type="search" placeholder="Search TODOs" leading={<Search />} />
        </Field>
        <Field label="Model">
          <Select defaultValue="default">
            <option value="default">Default</option>
            <option value="faster">Faster</option>
          </Select>
        </Field>
        <Field label="Small" hint="32px, for dense rows">
          <Input size="sm" placeholder="Small" />
        </Field>
        <Field label="Disabled">
          <Input disabled defaultValue="Can’t change this" leading={<Lock />} />
        </Field>
        <Field label="Notes" className="col-span-2">
          <Textarea placeholder="Anything Claude should know before it starts" />
        </Field>
        <Field label="Prompt" hint="Mono, for code and paths" className="col-span-2">
          <Textarea mono defaultValue="Summarize the notes in docs/workshop.md" />
        </Field>
      </div>
    </GallerySection>
  );
}

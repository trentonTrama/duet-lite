import { Card, Markdown } from '../components/ui/index.ts';
import { GallerySection } from './GallerySection.tsx';

// What Claude writes, for the `#/ui` page. Invented, and with HTML that must show as text.
const sample = `# Workshop plan

Booked the room for **Tuesday**; the agenda is in #12. Notes from Sam are [in the doc](https://example.com/notes).

- [x] Book room 4B
- [ ] Send the agenda
- Ask about ~~Friday~~ the projector

| Session | Time |
| --- | --- |
| Welcome | 10:00 |
| Breakout | 10:30 |

> Keep it under an hour.

Run \`npm run plan\`, or:

\`\`\`
plan --room 4B --day tue
\`\`\`

This stays text: <b>not bold</b>`;

export function MarkdownGallery() {
  return (
    <GallerySection title="Markdown">
      <Card className="w-full">
        <Markdown>{sample}</Markdown>
      </Card>
    </GallerySection>
  );
}

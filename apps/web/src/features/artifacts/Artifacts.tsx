import { useState } from 'react';
import { ArtifactList } from './components/ArtifactList.tsx';
import { ArtifactView } from './components/ArtifactView.tsx';
import type { ArtifactOwner } from './hooks/useArtifacts.ts';

export type ArtifactsProps = {
  owner: ArtifactOwner;
  /** The open artifact's name, from the address, or null for the list. */
  name: string | null;
  /** The address of an artifact by name, or of the list for null: `#/t/3/a/report.md`, `#/t/3/artifacts`. */
  href: (name: string | null) => string;
  /** On a page whose one vermilion action is elsewhere, such as a meeting's, New artifact is plain. */
  quiet?: boolean;
};

/**
 * A TODO's, meeting's or conversation's artifacts: the list, or one of them. The page that hosts
 * it keeps which one is open in its address.
 */
export function Artifacts({ owner, name, href, quiet = false }: ArtifactsProps) {
  // A file just made opens in the editor, as today.
  const [editing, setEditing] = useState<string | null>(null);
  // Leaving the file leaves its editor: opened again later, it shows the file.
  const [shown, setShown] = useState(name);
  if (shown !== name) {
    setShown(name);
    if (editing !== name) setEditing(null);
  }
  if (name === null)
    return (
      <ArtifactList
        owner={owner}
        href={href}
        quiet={quiet}
        onCreated={(created) => {
          setEditing(created);
          window.location.hash = href(created);
        }}
      />
    );
  return (
    <ArtifactView
      owner={owner}
      name={name}
      listHref={href(null)}
      editing={editing === name}
      onEditingChange={(on) => {
        setEditing(on ? name : null);
      }}
    />
  );
}

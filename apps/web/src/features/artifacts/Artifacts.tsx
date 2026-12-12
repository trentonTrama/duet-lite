import { ArtifactList } from './components/ArtifactList.tsx';
import { ArtifactView } from './components/ArtifactView.tsx';
import type { ArtifactOwner } from './hooks/useArtifacts.ts';

export type ArtifactsProps = {
  owner: ArtifactOwner;
  /** The open artifact's name, from the address, or null for the list. */
  name: string | null;
  /** The address of an artifact by name, or of the list for null: `#/t/3/a/report.md`, `#/t/3/artifacts`. */
  href: (name: string | null) => string;
};

/**
 * A TODO's, meeting's or conversation's artifacts: the list, or one of them. The page that hosts
 * it keeps which one is open in its address.
 */
export function Artifacts({ owner, name, href }: ArtifactsProps) {
  if (name === null) return <ArtifactList owner={owner} href={href} />;
  return <ArtifactView owner={owner} name={name} listHref={href(null)} />;
}

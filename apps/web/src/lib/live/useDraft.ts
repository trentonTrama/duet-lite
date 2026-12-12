import { useState } from 'react';

/**
 * Text being edited, over a saved copy that live updates may change at any moment. While the
 * user hasn't changed anything, the draft follows the saved copy. Once they have, it's theirs:
 * a new saved copy never overwrites it, and `changedElsewhere` says one came, so the page can
 * offer it. When the saved copy catches up with the draft, say after saving, they're one again.
 */
export function useDraft(saved: string) {
  const [draft, setDraft] = useState(saved);
  // The saved copy the draft started from.
  const [base, setBase] = useState(saved);
  if (saved !== base && (draft === base || draft === saved)) {
    // Adjusting state while rendering, as React suggests, so the old text never shows.
    setBase(saved);
    setDraft(saved);
  }
  const edited = draft !== base;
  return {
    draft,
    setDraft,
    edited,
    changedElsewhere: edited && saved !== base,
    /** Drops the edit and takes the saved copy. */
    discard: () => {
      setBase(saved);
      setDraft(saved);
    },
  };
}

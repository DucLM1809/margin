/**
 * The navigation state a Remove leaves the library with, so the library can
 * confirm it in a Toast: the Removed Book's title.
 */
export interface RemovedBook {
  removed: string;
}

export function removedBookState(title: string): RemovedBook {
  return { removed: title };
}

/** The title of the Book just Removed, from navigation state, or null when it names none. */
export function removedTitleIn(state: unknown): string | null {
  if (typeof state !== "object" || state === null || !("removed" in state)) return null;
  const { removed } = state;
  return typeof removed === "string" ? removed : null;
}

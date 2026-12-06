import type { HighlightId } from "./highlights";

/**
 * A change made on this Device that Sync hasn't sent yet: which record, and
 * what about it changed. `put` is the whole record, made or replaced; the
 * other kinds name the one field that changed, so another Device's change to
 * a different field of the same record survives (newest wins, field by field).
 * `at` is when the change was made, in milliseconds since the epoch.
 */
export type PendingChange =
  | { entity: "book"; id: string; kind: "put" | "favorite" | "status"; at: number }
  | { entity: "readingPosition"; id: string; kind: "put"; at: number }
  | { entity: "bookmark"; id: string; kind: "put" | "delete"; at: number }
  | {
      entity: "highlight";
      id: HighlightId;
      kind: "put" | "colour" | "note" | "delete";
      at: number;
    };

/** The Book a change names by its id: a Book's own, or a Reading position's (keyed by its Book). */
export function bookIdOf(change: PendingChange): string | null {
  switch (change.entity) {
    case "book":
    case "readingPosition":
      return change.id;
    case "bookmark":
    case "highlight":
      return null;
    default: {
      const _exhaustive: never = change;
      return _exhaustive;
    }
  }
}

/**
 * Whether Sync sends a change yet: Books (their identity, Favorite and Book
 * status) and Reading positions so far. The other changes wait in the outbox
 * for the slices that send them.
 */
export function isSent(change: PendingChange): boolean {
  switch (change.entity) {
    case "book":
    case "readingPosition":
      return true;
    case "bookmark":
    case "highlight":
      return false;
    default: {
      const _exhaustive: never = change;
      return _exhaustive;
    }
  }
}

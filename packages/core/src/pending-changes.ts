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

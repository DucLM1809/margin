import { z } from "zod";
import { DeviceId } from "./auth";

// Sync (#85): a Device pushes what changed on it and pulls what changed on the
// Account's other Devices. Records travel whole: a pull answers with each
// changed record as the server now keeps it. This slice syncs Book identity
// and Reading positions; the other records arrive with later slices.

/** Where a Device pushes its changes (POST) and pulls the Account's (GET), below the API's base path. */
export const SYNC_PATH = "/sync";

/** The most records one push may carry. */
export const PUSH_LIMIT = 500;

/** The most changes one pull answers with, and how many when the Device doesn't ask. */
export const PULL_LIMIT = 500;

/**
 * How far a Device has pulled the Account's changes: the change log's
 * sequence number of the last change it has, 0 before its first pull.
 */
export const SyncCursor = z.number().int().nonnegative().brand<"SyncCursor">();
export type SyncCursor = z.infer<typeof SyncCursor>;

/** The cursor of a Device that has pulled nothing yet. */
export const START_CURSOR = SyncCursor.parse(0);

/** SHA-256 of an EPUB file, lowercase hex: a Book's identity across Devices. */
export const ContentHash = z
  .string()
  .regex(/^[0-9a-f]{64}$/)
  .brand<"ContentHash">();
export type ContentHash = z.infer<typeof ContentHash>;

/** The longest title, author or language a Book syncs with; a Device cuts longer ones short. */
export const BOOK_TEXT_LIMIT = 1000;

/** Milliseconds since the epoch. */
const Time = z.number().int().nonnegative();

/**
 * What every Device knows about a Book: its id and the facts read from its
 * file. The server keeps the first id it saw for a content hash, so two
 * Devices that imported one file end with one Book. None of it changes after
 * import; a Generated cover is worked out from the content hash.
 */
export const SyncedBook = z.object({
  id: z.uuid(),
  contentHash: ContentHash,
  title: z.string().min(1).max(BOOK_TEXT_LIMIT),
  author: z.string().max(BOOK_TEXT_LIMIT).nullable(),
  language: z.string().max(BOOK_TEXT_LIMIT).nullable(),
  chapterCount: z.number().int().nonnegative(),
  pageCount: z.number().int().nonnegative(),
  addedAt: Time,
});
export type SyncedBook = z.infer<typeof SyncedBook>;

/**
 * A Reading position as a Device pushes it: one per Book, the newest wins
 * (ties go to the larger Device id). `updatedAt` is when it was recorded.
 */
export const PushedReadingPosition = z.object({
  bookId: z.uuid(),
  /** The CFI of the first character on the Screen. */
  cfi: z.string().min(1).max(10_000),
  /** Number of the chapter (from 1), or null before the first chapter. */
  chapter: z.number().int().positive().nullable(),
  page: z.number().int().positive(),
  fraction: z.number().min(0).max(1),
  updatedAt: Time,
});
export type PushedReadingPosition = z.infer<typeof PushedReadingPosition>;

/** A Reading position as the server keeps it, with the Device that recorded it. */
export const SyncedReadingPosition = PushedReadingPosition.extend({ deviceId: DeviceId });
export type SyncedReadingPosition = z.infer<typeof SyncedReadingPosition>;

/**
 * `POST /sync`: the changes a Device made, as whole records, applied in one
 * transaction: all of them or none. A Reading position's Book must be in the
 * push or already known to the Account.
 */
export const PushRequest = z.object({
  books: z.array(SyncedBook).max(PUSH_LIMIT),
  readingPositions: z.array(PushedReadingPosition).max(PUSH_LIMIT),
});
export type PushRequest = z.infer<typeof PushRequest>;

/** A Book pushed under one id that the Account already knows under another. */
export const BookIdChange = z.object({ pushed: z.uuid(), kept: z.uuid() });
export type BookIdChange = z.infer<typeof BookIdChange>;

/**
 * What a push did besides storing the records: the Account's cursor after
 * it, the Books the server keeps under another id (the Device rewrites them),
 * and the Reading positions it kept instead of the ones pushed, being newer.
 */
export const PushResponse = z.object({
  cursor: SyncCursor,
  bookIds: z.array(BookIdChange),
  readingPositions: z.array(SyncedReadingPosition),
});
export type PushResponse = z.infer<typeof PushResponse>;

/** The query of `GET /sync`: changes after `since`, at most `limit` of them. */
export const PullQuery = z.object({
  since: z.coerce.number().pipe(SyncCursor),
  limit: z.coerce.number().int().min(1).max(PULL_LIMIT).default(PULL_LIMIT),
});
export type PullQuery = z.infer<typeof PullQuery>;

/**
 * `GET /sync?since=`: the records changed after the cursor, as they are now,
 * a page at a time; `more` when another page follows from `cursor`.
 */
export const PullResponse = z.object({
  books: z.array(SyncedBook),
  readingPositions: z.array(SyncedReadingPosition),
  cursor: SyncCursor,
  more: z.boolean(),
});
export type PullResponse = z.infer<typeof PullResponse>;

/**
 * Whether one Reading position wins over another: the newer, or, recorded
 * in the same millisecond, the one from the larger Device id, so every Device
 * and the server settle a tie the same way.
 */
export function isNewerPosition({
  position,
  than,
}: {
  position: Pick<SyncedReadingPosition, "updatedAt" | "deviceId">;
  than: Pick<SyncedReadingPosition, "updatedAt" | "deviceId">;
}): boolean {
  if (position.updatedAt !== than.updatedAt) return position.updatedAt > than.updatedAt;
  return position.deviceId > than.deviceId;
}

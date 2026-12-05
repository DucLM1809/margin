import { z } from "zod";
import { DeviceId, DeviceKind } from "./auth";

// Sync (#85): a Device pushes what changed on it and pulls what changed on the
// Account's other Devices. A pull answers with each changed record as the
// server now keeps it. Books' identity, Favorite and Book status, and Reading
// positions sync so far; the other records arrive with later slices.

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
 * What every Device knows about a Book from its file, as a Device pushes it:
 * its id and the facts read from the file. The server keeps the first id it
 * saw for a content hash, so two Devices that imported one file end with one
 * Book. None of it changes after import; a Generated cover is worked out from
 * the content hash.
 */
export const PushedBook = z.object({
  id: z.uuid(),
  contentHash: ContentHash,
  title: z.string().min(1).max(BOOK_TEXT_LIMIT),
  author: z.string().max(BOOK_TEXT_LIMIT).nullable(),
  language: z.string().max(BOOK_TEXT_LIMIT).nullable(),
  chapterCount: z.number().int().nonnegative(),
  pageCount: z.number().int().nonnegative(),
  addedAt: Time,
});
export type PushedBook = z.infer<typeof PushedBook>;

/** A Book status as it syncs: Finished carries when the Book was marked so. */
export const SyncedBookStatus = z.discriminatedUnion("status", [
  z.object({ status: z.literal("NEW") }),
  z.object({ status: z.literal("READING") }),
  z.object({ status: z.literal("FINISHED"), finishedAt: Time }),
]);
export type SyncedBookStatus = z.infer<typeof SyncedBookStatus>;

/**
 * When a change was made (ms since the epoch) and on which Device: of two
 * changes to one thing, the newer wins, and of two made in the same
 * millisecond, the one from the larger Device id (see `isNewerChange`).
 */
export const ChangeStamp = z.object({ updatedAt: Time, deviceId: DeviceId });
export type ChangeStamp = z.infer<typeof ChangeStamp>;

/**
 * A Book as the server keeps it: its facts, and its Favorite and Book status
 * (one field with the finished time), each with the change it holds. Fields
 * no Device has changed hold the change of the Device that first pushed the
 * Book, at time 0, so any change made on a Device wins over them.
 */
export const SyncedBook = PushedBook.extend({
  favorite: ChangeStamp.extend({ value: z.boolean() }),
  status: ChangeStamp.extend({ value: SyncedBookStatus }),
});
export type SyncedBook = z.infer<typeof SyncedBook>;

/**
 * A change a Device made to one field of a Book (newest wins, field by
 * field), with when it was made: a Favorite set or cleared, or a new Book
 * status. The pushing Device made it.
 */
export const PushedBookChange = z.discriminatedUnion("field", [
  z.object({ bookId: z.uuid(), field: z.literal("favorite"), value: z.boolean(), updatedAt: Time }),
  z.object({
    bookId: z.uuid(),
    field: z.literal("status"),
    value: SyncedBookStatus,
    updatedAt: Time,
  }),
]);
export type PushedBookChange = z.infer<typeof PushedBookChange>;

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

/**
 * A Reading position as the server keeps it, with the Device that recorded
 * it and that Device's kind, so others can say where the Book was last read.
 */
export const SyncedReadingPosition = PushedReadingPosition.extend({
  deviceId: DeviceId,
  deviceKind: DeviceKind,
});
export type SyncedReadingPosition = z.infer<typeof SyncedReadingPosition>;

/**
 * `POST /sync`: the changes a Device made, applied in one transaction: all of
 * them or none. Books and Reading positions travel whole, Books' Favorites
 * and statuses a field at a time. A Book change's or Reading position's Book
 * must be in the push or already known to the Account.
 */
export const PushRequest = z.object({
  books: z.array(PushedBook).max(PUSH_LIMIT),
  // A push from a Device on an older version of the app has none.
  bookChanges: z.array(PushedBookChange).max(PUSH_LIMIT).default([]),
  readingPositions: z.array(PushedReadingPosition).max(PUSH_LIMIT),
});
export type PushRequest = z.infer<typeof PushRequest>;

/** A Book pushed under one id that the Account already knows under another. */
export const BookIdChange = z.object({ pushed: z.uuid(), kept: z.uuid() });
export type BookIdChange = z.infer<typeof BookIdChange>;

/**
 * What a push did besides storing the records: the Account's cursor after
 * it, the Books the server keeps under another id (the Device rewrites them),
 * and the Books and Reading positions it kept instead of the changes pushed,
 * holding newer ones.
 */
export const PushResponse = z.object({
  cursor: SyncCursor,
  bookIds: z.array(BookIdChange),
  books: z.array(SyncedBook),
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
 * Whether one change wins over another to the same thing (a Reading
 * position, or one field of a Book): the newer, or, made in the same
 * millisecond, the one from the larger Device id, so every Device and the
 * server settle a tie the same way.
 */
export function isNewerChange({
  change,
  than,
}: {
  change: ChangeStamp;
  than: ChangeStamp;
}): boolean {
  if (change.updatedAt !== than.updatedAt) return change.updatedAt > than.updatedAt;
  return change.deviceId > than.deviceId;
}

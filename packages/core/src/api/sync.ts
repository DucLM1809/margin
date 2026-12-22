import { z } from "zod";
import { DeviceId, DeviceKind } from "./auth";

// Sync (#85): a Device pushes what changed on it and pulls what changed on the
// Account's other Devices. A pull answers with each changed record as the
// server now keeps it. Books' identity, Favorite and Book status, Reading
// positions, Highlights with their Notes, Bookmarks, which Devices hold each
// Book's file, and the shared Reading settings sync so far; the other records
// arrive with later slices.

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
  /** EPUB or PDF; a Device before Book kinds pushes none, and its Books are EPUB. */
  kind: z.enum(["epub", "pdf"]).default("epub"),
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
 * A Book as the server keeps it: its facts, its Favorite and Book status
 * (one field with the finished time), each with the change it holds, and
 * the Account's Devices holding its file (Book on Device). Fields no Device
 * has changed hold the change of the Device that first pushed the Book, at
 * time 0, so any change made on a Device wins over them.
 */
export const SyncedBook = PushedBook.extend({
  /**
   * As stored, so a Device keeps a kind it can't open (a later version's) as
   * received; none from an API before Book kinds, whose Books are EPUB.
   */
  kind: z.string().min(1).max(BOOK_TEXT_LIMIT).default("epub"),
  favorite: ChangeStamp.extend({ value: z.boolean() }),
  status: ChangeStamp.extend({ value: SyncedBookStatus }),
  /** The signed-in Devices that hold its file, by id, smallest first. */
  heldOn: z.array(DeviceId),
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

const CFI_LIMIT = 10_000;

/** A Page and a character offset in that Page's text (CONTEXT.md). */
const PdfLocation = z.object({
  page: z.number().int().positive(),
  offset: z.number().int().nonnegative(),
});

/** A CFI in an EPUB: the one kind of location every version of Margin reads. */
export const EpubLocation = z.object({
  kind: z.literal("epub"),
  cfi: z.string().min(1).max(CFI_LIMIT),
});

/**
 * Where a Reading position or Bookmark is in its Book, keyed by the Book's
 * kind: a CFI in an EPUB, a PDF location in a PDF.
 */
export const SyncedLocation = z.discriminatedUnion("kind", [
  EpubLocation,
  z.object({ kind: z.literal("pdf"), ...PdfLocation.shape }),
]);
export type SyncedLocation = z.infer<typeof SyncedLocation>;

/** A range CFI in an EPUB (the shape `isRangeCfi` in @margin/epub checks). */
export const EpubRange = z.object({
  kind: z.literal("epub"),
  cfi: z
    .string()
    .max(CFI_LIMIT)
    .regex(/^epubcfi\([^,]+,[^,]+,[^,]+\)$/),
});

/** Where a Highlight's text is in its Book: a range CFI in an EPUB, two PDF locations in a PDF. */
export const SyncedRange = z.discriminatedUnion("kind", [
  EpubRange,
  z.object({ kind: z.literal("pdf"), start: PdfLocation, end: PdfLocation }),
]);
export type SyncedRange = z.infer<typeof SyncedRange>;

/** Any kind, kept whole, so a Device keeps the kinds it can't read as received. */
export const PulledLocation = z.looseObject({ kind: z.string() });
export type PulledLocation = z.infer<typeof PulledLocation>;

/** Also takes a record as Devices before locations send it: a bare EPUB `cfi`, no `location`. */
function withBareCfi<Schema extends z.ZodType>(schema: Schema) {
  return z.preprocess(
    (record) =>
      typeof record === "object" && record !== null && !("location" in record) && "cfi" in record
        ? { ...record, location: { kind: "epub", cfi: record.cfi } }
        : record,
    schema,
  );
}

const ReadingPositionFields = z.object({
  bookId: z.uuid(),
  /** Where the first character on the Screen is. */
  location: SyncedLocation,
  /** Number of the chapter (from 1), or null before the first chapter. */
  chapter: z.number().int().positive().nullable(),
  page: z.number().int().positive(),
  fraction: z.number().min(0).max(1),
  updatedAt: Time,
});
/**
 * A Reading position as a Device pushes it: one per Book, the newest wins
 * (ties go to the larger Device id). `updatedAt` is when it was recorded.
 */
export const PushedReadingPosition = withBareCfi(ReadingPositionFields);
export type PushedReadingPosition = z.infer<typeof PushedReadingPosition>;

/**
 * A Reading position as the server keeps it, with the Device that recorded
 * it and that Device's kind, so others can say where the Book was last read.
 */
export const SyncedReadingPosition = withBareCfi(
  ReadingPositionFields.extend({
    location: PulledLocation,
    deviceId: DeviceId,
    deviceKind: DeviceKind,
  }),
);
export type SyncedReadingPosition = z.infer<typeof SyncedReadingPosition>;

/** The colours a Highlight can have (see CONTEXT.md). */
export const HIGHLIGHT_COLOURS = ["YELLOW", "GREEN", "PINK"] as const;

/** The longest highlighted text, or Note, a Highlight syncs with. */
export const HIGHLIGHT_TEXT_LIMIT = 100_000;

/** A Note as it syncs: never blank, or null when the Highlight has none. */
const SyncedNote = z.string().max(HIGHLIGHT_TEXT_LIMIT).regex(/\S/).nullable();

/** Where a Highlight's text starts in its Book: the same on every Device (ADR-0002). */
export const SyncedHighlightPlace = z.object({
  page: z.number().int().positive(),
  /** Number of the chapter (from 1), or null before the first chapter. */
  chapter: z.number().int().positive().nullable(),
});

const HighlightFields = z.object({
  id: z.uuid(),
  bookId: z.uuid(),
  location: SyncedRange,
  text: z.string().max(HIGHLIGHT_TEXT_LIMIT),
  colour: z.enum(HIGHLIGHT_COLOURS),
  note: SyncedNote,
  createdAt: Time,
  place: SyncedHighlightPlace.nullable(),
  deletedAt: Time.nullable(),
});
/**
 * A Highlight as a Device pushes it: its id (made on the Device that made
 * it), its Book, its text range, and where it is in the Book when the Device
 * placed it, so Devices without the Book's text can show its Page and
 * chapter. Its colour and Note as they are now are kept only by an Account
 * that doesn't know the Highlight yet, as changed on no Device; changes to
 * them travel as `PushedHighlightChange`s. A deleted one carries when it was
 * deleted: a deletion wins over any change, whatever the times.
 */
export const PushedHighlight = withBareCfi(HighlightFields);
export type PushedHighlight = z.infer<typeof PushedHighlight>;

/**
 * A Highlight as the server keeps it: its colour and Note each with the
 * change it holds (newest wins, field by field). Fields no Device has changed
 * hold the change of the Device that first pushed it, at time 0.
 */
export const SyncedHighlight = withBareCfi(
  HighlightFields.extend({
    location: PulledLocation,
    colour: ChangeStamp.extend({ value: z.enum(HIGHLIGHT_COLOURS) }),
    note: ChangeStamp.extend({ value: SyncedNote }),
  }),
);
export type SyncedHighlight = z.infer<typeof SyncedHighlight>;

/**
 * A change a Device made to one field of a Highlight, with when it was made:
 * a new colour, or a Note written, edited or cleared. The pushing Device made it.
 */
export const PushedHighlightChange = z.discriminatedUnion("field", [
  z.object({
    highlightId: z.uuid(),
    field: z.literal("colour"),
    value: z.enum(HIGHLIGHT_COLOURS),
    updatedAt: Time,
  }),
  z.object({ highlightId: z.uuid(), field: z.literal("note"), value: SyncedNote, updatedAt: Time }),
]);
export type PushedHighlightChange = z.infer<typeof PushedHighlightChange>;

const BookmarkFields = z.object({
  id: z.uuid(),
  bookId: z.uuid(),
  location: SyncedLocation,
  page: z.number().int().positive(),
  snippet: z.string().max(BOOK_TEXT_LIMIT),
  createdAt: Time,
  deletedAt: Time.nullable(),
});
/**
 * A Bookmark as a Device pushes it: nothing about it changes once made, but
 * deleting it, which carries when it was deleted and wins whatever the times.
 */
export const PushedBookmark = withBareCfi(BookmarkFields);
export type PushedBookmark = z.infer<typeof PushedBookmark>;

/** A Bookmark as the server keeps it: as it was pushed, deleted once any Device deleted it. */
export const SyncedBookmark = withBareCfi(BookmarkFields.extend({ location: PulledLocation }));
export type SyncedBookmark = z.infer<typeof SyncedBookmark>;

/**
 * Whether the pushing Device holds a Book's file (Book on Device): importing
 * it there adds the Device to the Book's, Removing it there takes it off. Only
 * a Device says this of itself, so its latest word stands.
 */
export const PushedBookOnDevice = z.object({ bookId: z.uuid(), held: z.boolean() });
export type PushedBookOnDevice = z.infer<typeof PushedBookOnDevice>;

/** Reader themes: Day, Paper and Night. */
export const READER_THEMES = ["day", "paper", "night"] as const;

/** Reading faces: Literata, Source Serif, Atkinson Hyperlegible. */
export const TYPEFACES = ["literata", "source-serif", "atkinson"] as const;

/**
 * How a Page turn looks, as it syncs: the reader's engine (@margin/epub) owns
 * the styles, which the API doesn't load; a Library test checks the two agree,
 * but for Curl, which the API takes before the engine shows it (#164).
 */
export const SYNCED_PAGE_TURN_STYLES = ["fade", "none", "curl"] as const;

/**
 * The shared Reading settings, each with its value as a Device changed it:
 * theme, typeface and page-turn style are one set across an Account's
 * Devices, newest change winning setting by setting (see CONTEXT.md). Text
 * size, line spacing and margins belong to each Device and never sync.
 */
const SHARED_SETTING_SCHEMAS = [
  z.object({ setting: z.literal("theme"), value: z.enum(READER_THEMES) }),
  z.object({ setting: z.literal("typeface"), value: z.enum(TYPEFACES) }),
  z.object({ setting: z.literal("pageTurn"), value: z.enum(SYNCED_PAGE_TURN_STYLES) }),
] as const;

/** A change a Device made to one shared Reading setting, with when it was made. The pushing Device made it. */
export const PushedReadingSetting = z.discriminatedUnion("setting", [
  SHARED_SETTING_SCHEMAS[0].extend({ updatedAt: Time }),
  SHARED_SETTING_SCHEMAS[1].extend({ updatedAt: Time }),
  SHARED_SETTING_SCHEMAS[2].extend({ updatedAt: Time }),
]);
export type PushedReadingSetting = z.infer<typeof PushedReadingSetting>;

/** A shared Reading setting's name. */
export type SharedReadingSetting = PushedReadingSetting["setting"];

/**
 * A shared Reading setting as the server keeps it for an Account: the newest
 * change any Device made to it. One no Device has changed isn't kept.
 */
export const SyncedReadingSetting = z.discriminatedUnion("setting", [
  SHARED_SETTING_SCHEMAS[0].extend(ChangeStamp.shape),
  SHARED_SETTING_SCHEMAS[1].extend(ChangeStamp.shape),
  // Any style, so a Device keeps one only a later version knows as received.
  SHARED_SETTING_SCHEMAS[2].extend({ value: z.string().min(1), ...ChangeStamp.shape }),
]);
export type SyncedReadingSetting = z.infer<typeof SyncedReadingSetting>;

/**
 * `POST /sync`: the changes a Device made, applied in one transaction: all of
 * them or none. Books, Reading positions, Highlights and Bookmarks travel
 * whole, Books' Favorites and statuses and Highlights' colours and Notes a
 * field at a time, whether the Device holds each Book's file, and its
 * changes to the shared Reading settings, a setting at a time. A Book
 * change's, Reading position's, Highlight's, Bookmark's or Book on Device's
 * Book must be in the push or already known to the Account, and a Highlight
 * change's Highlight likewise.
 */
export const PushRequest = z.object({
  books: z.array(PushedBook).max(PUSH_LIMIT),
  // A push from a Device on an older version of the app has none of these.
  bookChanges: z.array(PushedBookChange).max(PUSH_LIMIT).default([]),
  readingPositions: z.array(PushedReadingPosition).max(PUSH_LIMIT),
  highlights: z.array(PushedHighlight).max(PUSH_LIMIT).default([]),
  highlightChanges: z.array(PushedHighlightChange).max(PUSH_LIMIT).default([]),
  bookmarks: z.array(PushedBookmark).max(PUSH_LIMIT).default([]),
  booksOnDevice: z.array(PushedBookOnDevice).max(PUSH_LIMIT).default([]),
  readingSettings: z.array(PushedReadingSetting).max(PUSH_LIMIT).default([]),
});
export type PushRequest = z.infer<typeof PushRequest>;

/** A Book pushed under one id that the Account already knows under another. */
export const BookIdChange = z.object({ pushed: z.uuid(), kept: z.uuid() });
export type BookIdChange = z.infer<typeof BookIdChange>;

/**
 * What a push did besides storing the records: the Account's cursor after
 * it, the Books the server keeps under another id (the Device rewrites them),
 * and the records it kept instead of the changes pushed: Books, Reading
 * positions, Highlights and shared Reading settings holding newer ones, and
 * Highlights and Bookmarks deleted on another Device.
 */
export const PushResponse = z.object({
  cursor: SyncCursor,
  bookIds: z.array(BookIdChange),
  books: z.array(SyncedBook),
  readingPositions: z.array(SyncedReadingPosition),
  highlights: z.array(SyncedHighlight),
  bookmarks: z.array(SyncedBookmark),
  readingSettings: z.array(SyncedReadingSetting),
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
  highlights: z.array(SyncedHighlight),
  bookmarks: z.array(SyncedBookmark),
  readingSettings: z.array(SyncedReadingSetting),
  cursor: SyncCursor,
  more: z.boolean(),
});
export type PullResponse = z.infer<typeof PullResponse>;

/**
 * Whether one change wins over another to the same thing (a Reading
 * position, one field of a Book or Highlight, or a shared Reading setting): the newer, or, made in the same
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

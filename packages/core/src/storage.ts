import { Dexie, type EntityTable } from "dexie";
import type { Chapter } from "@margin/epub";
import type { PdfChapter } from "@margin/pdf";
import type { DeviceId, DeviceKind } from "./api/auth";
import {
  START_CURSOR,
  type PushedBookChange,
  type PushedHighlightChange,
  type SyncedBook,
  type SyncedBookmark,
  type SyncedHighlight,
  type SyncedReadingPosition,
} from "./api/sync";
import type { Book, ReadingProgress } from "./book";
import type { Bookmark } from "./bookmarks";
import type { Highlight, HighlightPlace } from "./highlights";
import {
  storedKind,
  type BookLocation,
  type InEpub,
  type InPdf,
  type StoredEpub,
} from "./locations";
import { bookIdOf, type PendingChange } from "./pending-changes";
import { highlightPlace } from "./reading";
import {
  parseDeviceReadingSettings,
  parseReadingSettings,
  unchangedSharedSettings,
} from "./settings";

export interface BookRecord extends Omit<Book, "progress" | "lastRead" | "kind"> {
  kind: SyncedBook["kind"];
  /** Media type of the cover image in the file store, when the Book has one. */
  coverType: string | null;
  lastOpenedAt: number | null;
  updatedAt: number;
  /**
   * The change each field that syncs field by field holds (Book status with
   * its finished time is one field), so Sync can keep the newest change to
   * each. A field unchanged since import holds time 0.
   */
  fieldChanges: Record<BookField, FieldChange>;
  presence: BookPresence;
  /**
   * Whether another Device of the Account holds its file (Book on Device), as
   * Sync last heard; false on a Device that isn't signed in, or before it has.
   */
  onOtherDevices: boolean;
}

/** A Book's fields that sync field by field. */
export type BookField = PushedBookChange["field"];

/** When a field last changed (ms since the epoch), and on which Device. */
export interface FieldChange {
  at: number;
  madeOn: MadeOn;
}

/** Which Device made a change. */
export type MadeOn =
  | { kind: "this-device" }
  /** Another Device of the Account, whose change Sync brought here. */
  | { kind: "other-device"; deviceId: DeviceId };

/**
 * Whether a Book's file is on this Device. Removed and Not on this Device
 * both leave the Book unreadable here until its file is imported.
 */
export type BookPresence =
  /** Imported here, its file in the file store. */
  | { kind: "here" }
  /** Imported here, then Removed: its file deleted, its record kept. */
  | { kind: "removed"; at: number }
  /** Not on this Device: known from another Device, its file never imported here. */
  | { kind: "elsewhere" };

/** Whether a Book's file is on this Device, so it can be read. */
export function isHere(record: BookRecord): boolean {
  return record.presence.kind === "here";
}

/** Whether a Book is of a kind this version can import. */
export function isSupportedKind(kind: string): kind is "epub" | "pdf" {
  return kind === "epub" || kind === "pdf";
}

/**
 * Whether a Book is in the library here: its file is here, or it is of a
 * kind this version can't open (so never imported here) and not Removed.
 */
export function isListed(record: BookRecord): boolean {
  return isHere(record) || (!isSupportedKind(record.kind) && record.presence.kind === "elsewhere");
}

export type BookTextRecord = EpubTextRecord | PdfTextRecord;

export interface EpubTextRecord {
  bookId: string;
  /** Absent on records stored before PDF Books, all EPUBs. */
  kind?: "epub";
  chapters: Chapter[];
  /** CFI of each Page's first character; positions[0] is Page 1. */
  positions: string[];
}

export interface PdfTextRecord {
  bookId: string;
  kind: "pdf";
  chapters: PdfChapter[];
}

export function epubTextOf(text: BookTextRecord | undefined): EpubTextRecord | undefined {
  return text?.kind === "pdf" ? undefined : text;
}

/** A Book's Reading position: one per Book, the latest recorded. */
export type ReadingPositionRecord = ReadingProgress &
  (StoredEpub<InEpub<BookLocation>> | InPdf<BookLocation>) & {
    bookId: string;
    updatedAt: number;
    recordedOn: RecordedOn;
  };

/** A stored Reading position, unless its location is of a kind this version can't read. */
export function readablePosition(
  row: ReadingPositionRecord | undefined,
): ReadingPositionRecord | undefined {
  return row && storedKind(row) !== null ? row : undefined;
}

/** Which Device recorded a Reading position. */
export type RecordedOn =
  | { kind: "this-device" }
  /**
   * Another Device of the Account, whose position Sync brought here, with
   * its kind; null for one brought before Devices' kinds synced.
   */
  | { kind: "other-device"; deviceId: DeviceId; deviceKind: DeviceKind | null };

/** A Bookmark, stored as it is handed out, plus when it was deleted and where it came from. */
export type BookmarkRecord = (StoredEpub<InEpub<Bookmark>> | InPdf<Bookmark>) &
  Tombstoned & { origin: Origin };

/**
 * Where a Highlight or Bookmark came from: made on this Device, so Sync
 * sends it to whichever Account the Device signs in to, or brought by Sync
 * from another Device of the Account, or of an earlier Account, which sent it.
 * Changes to an earlier Account's stay on this Device.
 */
export type Origin = "made-here" | "synced" | "earlier-account";

/** Whether Sync sends the changes made here to a Highlight or Bookmark. */
export function isChangeSent({ origin }: { origin: Origin }): boolean {
  switch (origin) {
    case "made-here":
    case "synced":
      return true;
    case "earlier-account":
      return false;
    default: {
      const _exhaustive: never = origin;
      return _exhaustive;
    }
  }
}

/**
 * A record that syncs is never removed: deleting it marks when (ms since the
 * epoch), so Sync can tell other Devices. Reads leave deleted records out.
 */
export interface Tombstoned {
  deletedAt: number | null;
}

/** Whether a stored record has been deleted (see Tombstoned). */
export function isDeleted(record: unknown): boolean {
  return isObject(record) && typeof record.deletedAt === "number";
}

/** A Highlight's fields that sync field by field. */
export type HighlightField = PushedHighlightChange["field"];

/**
 * A Highlight, stored as it is handed out, plus when it was deleted, where it
 * came from, and the change each field that syncs field by field holds (a
 * field unchanged since the Highlight was made holds the time it was made);
 * parsed on the way out (parseHighlight).
 */
export type HighlightRecord = (StoredEpub<InEpub<Highlight>> | InPdf<Highlight>) &
  Tombstoned & {
    fieldChanges: Record<HighlightField, FieldChange>;
    origin: Origin;
    /**
     * Where it was when made, so it can be shown without the Book's text;
     * absent when its Book's text wasn't here to place it.
     */
    place?: HighlightPlace;
  };

/** A setting stored by key. */
export type SettingRecord =
  /**
   * The Reading settings that belong to this Device (text size, line spacing
   * and margins); parsed on the way out, as an older version may have saved them.
   */
  | { key: "reading"; value: unknown }
  /**
   * The Reading settings shared across the Account's Devices (theme, typeface
   * and page-turn style), each with the change it holds; parsed on the way out.
   */
  | { key: "sharedReading"; value: unknown }
  /** Present once the welcome has been shown on this Device. */
  | { key: "welcomed"; value: true }
  /** The Account this Device is signed in to, and its Device id; parsed on the way out. */
  | { key: "account"; value: unknown }
  /** The address a sign-in link was last sent to, until sign-in; parsed on the way out. */
  | { key: "signInAddress"; value: unknown }
  /** How far Sync has got for the Device signed in here; parsed on the way out. */
  | { key: "sync"; value: unknown }
  /** Whether the Sync switch is on on this Device; parsed on the way out. */
  | { key: "syncSwitch"; value: unknown };

/**
 * A record pulled with a location this version can't read, kept until one it
 * can read arrives for the same record. PDF locations aren't parked: they live
 * in the same tables as EPUB ones, told apart by kind. A version that learns a
 * kind pulls the Account's records again, as version 15 does for PDFs. `id` is the Book's for a Reading position.
 */
export type UnknownLocationRecord =
  | { entity: "readingPosition"; id: string; record: SyncedReadingPosition }
  | { entity: "highlight"; id: string; record: SyncedHighlight }
  | { entity: "bookmark"; id: string; record: SyncedBookmark };

/** A change waiting to sync, in the order made (`seq`). */
export type OutboxRecord = PendingChange & { seq: number };

export type MarginDatabase = Dexie & {
  outbox: EntityTable<OutboxRecord, "seq">;
  books: EntityTable<BookRecord, "id">;
  bookTexts: EntityTable<BookTextRecord, "bookId">;
  readingPositions: EntityTable<ReadingPositionRecord, "bookId">;
  settings: EntityTable<SettingRecord, "key">;
  bookmarks: EntityTable<BookmarkRecord, "id">;
  highlights: EntityTable<HighlightRecord, "id">;
  unknownLocations: Dexie.Table<UnknownLocationRecord, [UnknownLocationRecord["entity"], string]>;
};

export function openDatabase(name: string): MarginDatabase {
  // eslint-disable-next-line @typescript-eslint/consistent-type-assertions -- Dexie's documented typing: the tables exist once db.version().stores() below declares them.
  const db = new Dexie(name) as MarginDatabase;
  db.version(1).stores({
    books: "id, updatedAt",
  });
  db.version(2).stores({
    books: "id, &contentHash, updatedAt",
    bookTexts: "bookId",
  });
  db.version(3).stores({
    readingPositions: "bookId",
  });
  db.version(4).stores({
    settings: "key",
  });
  db.version(5)
    .stores({
      bookmarks: "id, bookId",
    })
    // Chapters imported before they kept their start CFI open at their start Page.
    .upgrade((tx) =>
      tx
        .table("bookTexts")
        .toCollection()
        .modify((text: unknown) => addChapterStarts(text)),
    );
  db.version(6).stores({
    highlights: "id, bookId",
  });
  db.version(7)
    .stores({
      outbox: "++seq",
    })
    // Records that sync gain tombstones and per-field times; Highlights keep
    // their place, so they stay placed on a Device without the Book's text.
    .upgrade(async (tx) => {
      const texts: unknown[] = await tx.table("bookTexts").toArray();
      const textOf = new Map(
        texts.flatMap((text) => {
          const parsed = parseBookText(text);
          return parsed ? [[parsed.bookId, parsed] as const] : [];
        }),
      );
      await Promise.all([
        tx
          .table("books")
          .toCollection()
          .modify((book: unknown) => addFieldTimes({ record: book, fields: BOOK_FIELD_TIMES })),
        tx
          .table("bookmarks")
          .toCollection()
          .modify((bookmark: unknown) => addTombstone(bookmark)),
        tx
          .table("highlights")
          .toCollection()
          .modify((highlight: unknown) => {
            addTombstone(highlight);
            addFieldTimes({ record: highlight, fields: HIGHLIGHT_FIELD_TIMES });
            addPlace({ highlight, textOf });
          }),
      ]);
    });
  // Books say whether their file is here instead of only when it was Removed;
  // Reading positions name the Device that recorded them, every earlier one this one.
  db.version(8)
    .stores({})
    .upgrade((tx) =>
      Promise.all([
        tx
          .table("books")
          .toCollection()
          .modify((book: unknown) => addPresence(book)),
        tx
          .table("readingPositions")
          .toCollection()
          .modify((position: unknown) => {
            if (isObject(position) && !("recordedOn" in position)) {
              position.recordedOn = { kind: "this-device" } satisfies RecordedOn;
            }
          }),
      ]),
    );
  // Books' Favorite and Book status sync with the Device that changed them
  // (every earlier change this one's); Reading positions from other Devices
  // say what kind of Device recorded them, unknown for earlier ones.
  db.version(9)
    .stores({})
    .upgrade((tx) =>
      Promise.all([
        tx
          .table("books")
          .toCollection()
          .modify((book: unknown) => addFieldChanges(book)),
        tx
          .table("readingPositions")
          .toCollection()
          .modify((position: unknown) => {
            if (!isObject(position) || !isObject(position.recordedOn)) return;
            const { recordedOn } = position;
            if (recordedOn.kind === "other-device" && !("deviceKind" in recordedOn)) {
              recordedOn.deviceKind = null;
            }
          }),
      ]),
    );
  // Highlights and Bookmarks sync: each says where it came from (every earlier
  // one made here), and a Highlight's field times become changes made here.
  db.version(10)
    .stores({})
    .upgrade((tx) =>
      Promise.all([
        tx
          .table("highlights")
          .toCollection()
          .modify((highlight: unknown) => {
            addOrigin(highlight);
            addHighlightFieldChanges(highlight);
          }),
        tx
          .table("bookmarks")
          .toCollection()
          .modify((bookmark: unknown) => addOrigin(bookmark)),
      ]),
    );
  // Which Devices hold each Book's file syncs: no Book is known to be on
  // another Device until Sync says so.
  db.version(11)
    .stores({})
    .upgrade((tx) =>
      tx
        .table("books")
        .toCollection()
        .modify((book: unknown) => {
          if (isObject(book) && !("onOtherDevices" in book)) book.onOtherDevices = false;
        }),
    );
  // Reading settings split: theme, typeface and page-turn style sync, kept
  // apart with the change each holds (none yet: changed on no Device, so the
  // Account's win and nothing waits to sync); the rest stay this Device's.
  db.version(12)
    .stores({})
    .upgrade(async (tx) => {
      const settings = tx.table<SettingRecord, string>("settings");
      const stored = await settings.get("reading");
      if (!stored) return;
      const all = parseReadingSettings(stored.value);
      await settings.bulkPut([
        { key: "reading", value: parseDeviceReadingSettings(all) },
        { key: "sharedReading", value: unchangedSharedSettings(all) },
      ]);
    });
  db.version(13).stores({
    unknownLocations: "[entity+id]",
  });
  // Books carry their kind: every earlier one an EPUB.
  db.version(14)
    .stores({})
    .upgrade((tx) =>
      tx
        .table("books")
        .toCollection()
        .modify((book: unknown) => {
          if (isObject(book) && !("kind" in book)) book.kind = "epub";
        }),
    );
  // PDF locations are read from here on. Those parked before are pulled again
  // whole, from the start; each leaves unknownLocations once it is applied.
  db.version(15)
    .stores({})
    .upgrade(async (tx) => {
      const parked: unknown[] = await tx.table("unknownLocations").toArray();
      if (!parked.some(isParkedPdf)) return;
      await tx
        .table("settings")
        .where("key")
        .equals("sync")
        .modify((setting: unknown) => {
          if (isObject(setting) && isObject(setting.value)) setting.value.cursor = START_CURSOR;
        });
    });
  return db;
}

function isParkedPdf(parked: unknown): boolean {
  return (
    isObject(parked) &&
    isObject(parked.record) &&
    isObject(parked.record.location) &&
    parked.record.location.kind === "pdf"
  );
}

/** Mark a stored Highlight or Bookmark made here, as every one was before they synced. */
function addOrigin(record: unknown): void {
  if (isObject(record) && !("origin" in record)) record.origin = "made-here" satisfies Origin;
}

/** Turn a stored Highlight's field times (version 7) into changes made on this Device. */
function addHighlightFieldChanges(highlight: unknown): void {
  if (!isObject(highlight) || "fieldChanges" in highlight) return;
  const times = isObject(highlight.fieldTimes) ? highlight.fieldTimes : {};
  const updatedAt = typeof highlight.updatedAt === "number" ? highlight.updatedAt : 0;
  const changeAt = (time: unknown): FieldChange => ({
    at: typeof time === "number" ? time : updatedAt,
    madeOn: { kind: "this-device" },
  });
  highlight.fieldChanges = {
    colour: changeAt(times.colour),
    note: changeAt(times.note),
  } satisfies HighlightRecord["fieldChanges"];
  delete highlight.fieldTimes;
}

/**
 * Turn a stored Book's field times into changes made on this Device. Version
 * 7 timed every field from import, so a field still as imported (not a
 * Favorite, New) is taken as unchanged: time 0.
 */
function addFieldChanges(book: unknown): void {
  if (!isObject(book) || "fieldChanges" in book) return;
  const times = isObject(book.fieldTimes) ? book.fieldTimes : {};
  const changeAt = ({ time, changed }: { time: unknown; changed: boolean }): FieldChange => ({
    at: changed && typeof time === "number" ? time : 0,
    madeOn: { kind: "this-device" },
  });
  book.fieldChanges = {
    favorite: changeAt({ time: times.favorite, changed: book.favorite === true }),
    status: changeAt({ time: times.status, changed: book.status !== "NEW" }),
  } satisfies BookRecord["fieldChanges"];
  delete book.fieldTimes;
}

/** Turn a stored Book's time of Remove (or none) into its presence. */
function addPresence(book: unknown): void {
  if (!isObject(book) || "presence" in book) return;
  const { removedAt } = book;
  book.presence = (
    typeof removedAt === "number" ? { kind: "removed", at: removedAt } : { kind: "here" }
  ) satisfies BookPresence;
  delete book.removedAt;
}

/** The library's write queue: changes run one after another, in the order asked for. */
export type WriteQueue = <T>(change: () => Promise<T>) => Promise<T>;

/**
 * Give a Book a new id in every record that names it (its text, Reading
 * position, Bookmarks, Highlights and changes waiting to sync); call inside
 * one transaction over them all. False when there is no Book `from`, or a
 * Book `to` is here already.
 */
export async function changeBookId({
  db,
  from,
  to,
}: {
  db: MarginDatabase;
  from: string;
  to: string;
}): Promise<boolean> {
  const [book, taken] = await Promise.all([db.books.get(from), db.books.get(to)]);
  if (!book || taken) return false;
  await db.books.delete(from);
  await db.books.add({ ...book, id: to });
  const text = await db.bookTexts.get(from);
  if (text) {
    await db.bookTexts.delete(from);
    await db.bookTexts.put({ ...text, bookId: to });
  }
  const position = await db.readingPositions.get(from);
  if (position) {
    await db.readingPositions.delete(from);
    await db.readingPositions.put({ ...position, bookId: to });
  }
  await db.bookmarks.where("bookId").equals(from).modify({ bookId: to });
  await db.highlights.where("bookId").equals(from).modify({ bookId: to });
  await db.outbox.filter((change) => bookIdOf(change) === from).modify({ id: to });
  return true;
}

/** The tables `changeBookId` writes. */
export function tablesNamingBooks(db: MarginDatabase) {
  return [db.books, db.bookTexts, db.readingPositions, db.bookmarks, db.highlights, db.outbox];
}

/** Give each chapter of a stored BookTextRecord without a start the CFI of its start Page. */
function addChapterStarts(text: unknown): void {
  if (!isObject(text) || !Array.isArray(text.chapters) || !Array.isArray(text.positions)) return;
  const positions: unknown[] = text.positions;
  for (const chapter of text.chapters) {
    if (!isObject(chapter) || typeof chapter.start === "string") continue;
    const page = typeof chapter.page === "number" ? chapter.page : 1;
    const start = positions[page - 1] ?? positions[0];
    chapter.start = typeof start === "string" ? start : "";
  }
}

/** Mark a stored record not deleted, as every record was before tombstones. */
function addTombstone(record: unknown): void {
  if (isObject(record) && !("deletedAt" in record)) record.deletedAt = null;
}

// The fields each record timed on its own as version 7 stored them
// (fieldChanges since): a Book's and a Highlight's.
const BOOK_FIELD_TIMES = [
  "favorite",
  "status",
] as const satisfies readonly (keyof BookRecord["fieldChanges"])[];
const HIGHLIGHT_FIELD_TIMES = [
  "colour",
  "note",
] as const satisfies readonly (keyof HighlightRecord["fieldChanges"])[];

/** Give a stored record's fields the record's last update as their change times. */
function addFieldTimes({
  record,
  fields,
}: {
  record: unknown;
  fields: typeof BOOK_FIELD_TIMES | typeof HIGHLIGHT_FIELD_TIMES;
}): void {
  if (!isObject(record) || "fieldTimes" in record) return;
  const at = typeof record.updatedAt === "number" ? record.updatedAt : 0;
  record.fieldTimes = Object.fromEntries(fields.map((field) => [field, at]));
}

/** Keep where a stored Highlight is, from its Book's text, when the text is here. */
function addPlace({
  highlight,
  textOf,
}: {
  highlight: unknown;
  textOf: ReadonlyMap<string, EpubTextRecord>;
}): void {
  if (!isObject(highlight) || "place" in highlight) return;
  const { bookId, cfi } = highlight;
  const text = typeof bookId === "string" ? textOf.get(bookId) : undefined;
  if (!text || typeof cfi !== "string") return;
  try {
    highlight.place = highlightPlace({ ...text, cfi });
  } catch {
    // Left without a place: it is worked out from the text when shown.
  }
}

/** An EPUB's stored text, or null when the row isn't a whole one. */
function parseBookText(stored: unknown): EpubTextRecord | null {
  if (!isObject(stored) || typeof stored.bookId !== "string") return null;
  const { chapters, positions } = stored;
  if (!Array.isArray(chapters) || !Array.isArray(positions)) return null;
  const pages = positions.filter((position) => typeof position === "string");
  const parsed = chapters.flatMap((chapter: unknown) => {
    if (!isObject(chapter)) return [];
    const { title, depth, page, start } = chapter;
    return typeof title === "string" &&
      typeof depth === "number" &&
      typeof page === "number" &&
      typeof start === "string"
      ? [{ title, depth, page, start }]
      : [];
  });
  if (pages.length !== positions.length || parsed.length !== chapters.length) return null;
  return { bookId: stored.bookId, chapters: parsed, positions: pages };
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

/** Book files and covers live in OPFS, one directory per library, named by content hash. */
export class FileStore {
  constructor(private readonly dir: FileSystemDirectoryHandle) {}

  static async open(name: string): Promise<FileStore> {
    const root = await navigator.storage.getDirectory();
    return new FileStore(await root.getDirectoryHandle(name, { create: true }));
  }

  static async remove(name: string): Promise<void> {
    const root = await navigator.storage.getDirectory();
    try {
      await root.removeEntry(name, { recursive: true });
    } catch (error) {
      if (!isNotFound(error)) throw error;
    }
  }

  async write(key: string, blob: Blob): Promise<void> {
    const handle = await this.dir.getFileHandle(key, { create: true });
    const writable = await handle.createWritable();
    try {
      await writable.write(blob);
      await writable.close();
    } catch (error) {
      await writable.abort().catch(() => {});
      throw error;
    }
  }

  /** The stored bytes, or null when nothing is stored under the key. */
  async read(key: string, type: string): Promise<Blob | null> {
    try {
      const file = await (await this.dir.getFileHandle(key)).getFile();
      return new Blob([file], { type });
    } catch (error) {
      if (isNotFound(error)) return null;
      throw error;
    }
  }

  async delete(key: string): Promise<void> {
    await this.dir.removeEntry(key).catch(() => {});
  }
}

function isNotFound(error: unknown): boolean {
  return error instanceof DOMException && error.name === "NotFoundError";
}

export const bookFileKey = ({ contentHash, kind }: Pick<BookRecord, "contentHash" | "kind">) =>
  `${contentHash}.${kind}`;
export const coverFileKey = (contentHash: string) => `${contentHash}.cover`;

/** Ask the browser not to evict the library when space runs low. */
export async function keepStorage(): Promise<void> {
  if (!navigator.storage?.persist) return;
  if (await navigator.storage.persisted()) return;
  await navigator.storage.persist();
}

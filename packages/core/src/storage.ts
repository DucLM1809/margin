import { Dexie, type EntityTable } from "dexie";
import type { Chapter } from "@margin/epub";
import type { Book, ReadingProgress } from "./book";
import type { Bookmark } from "./bookmarks";
import type { Highlight } from "./highlights";

export interface BookRecord extends Omit<Book, "progress"> {
  /** Media type of the cover image in the file store, when the Book has one. */
  coverType: string | null;
  lastOpenedAt: number | null;
  finishedAt: number | null;
  updatedAt: number;
  removedAt: number | null;
}

/** What the reader needs from a Book's text, kept apart from the list of Books. */
export interface BookTextRecord {
  bookId: string;
  chapters: Chapter[];
  /** CFI of each Page's first character; positions[0] is Page 1. */
  positions: string[];
}

/** A Book's Reading position: one per Book, the latest recorded. */
export interface ReadingPositionRecord extends ReadingProgress {
  bookId: string;
  cfi: string;
  updatedAt: number;
}

/** A Bookmark, stored as it is handed out. */
export type BookmarkRecord = Bookmark;

/** A Highlight, stored as it is handed out; parsed on the way out (parseHighlight). */
export type HighlightRecord = Highlight;

/** A setting stored by key. */
export type SettingRecord =
  /** The Reading settings; the value is parsed on the way out, as an older version may have saved it. */
  | { key: "reading"; value: unknown }
  /** Present once the welcome has been shown on this Device. */
  | { key: "welcomed"; value: true };

export type MarginDatabase = Dexie & {
  books: EntityTable<BookRecord, "id">;
  bookTexts: EntityTable<BookTextRecord, "bookId">;
  readingPositions: EntityTable<ReadingPositionRecord, "bookId">;
  settings: EntityTable<SettingRecord, "key">;
  bookmarks: EntityTable<BookmarkRecord, "id">;
  highlights: EntityTable<HighlightRecord, "id">;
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
  return db;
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

export const bookFileKey = (contentHash: string) => `${contentHash}.epub`;
export const coverFileKey = (contentHash: string) => `${contentHash}.cover`;

/** Ask the browser not to evict the library when space runs low. */
export async function keepStorage(): Promise<void> {
  if (!navigator.storage?.persist) return;
  if (await navigator.storage.persisted()) return;
  await navigator.storage.persist();
}

import { EpubRejection, inspectEpub, type BookFacts } from "@margin/epub";
import { generatedCover, type Book, type BookStatus, type Chapter } from "./book";
import { inBookOrder, snippetOf, type Bookmark } from "./bookmarks";
import { placeOf, progressAt, readingBook, type OpenOutcome, type ScreenChange } from "./reading";
import { parseReadingSettings, type ReadingSettings } from "./settings";
import {
  bookFileKey,
  coverFileKey,
  FileStore,
  keepStorage,
  openDatabase,
  type BookRecord,
  type ReadingPositionRecord,
} from "./storage";

/** Why a file did not become a Book. More reasons arrive with the import queue. */
export type ImportFailure = "not-epub" | "damaged" | "duplicate";

/** How one file's Import ended. */
export type ImportOutcome =
  | { file: string; status: "added"; book: Book }
  | { file: string; status: "failed"; reason: ImportFailure };

export interface Library {
  /** Every Book in the library, excluding removed ones, oldest first. */
  books(): Promise<Book[]>;
  /** The Books opened on this Device, the last opened first. */
  recent(): Promise<Book[]>;
  /** Import EPUB files one at a time, in order; one failure doesn't stop the rest. */
  import(files: readonly File[]): Promise<ImportOutcome[]>;
  /** A Book's table of contents with each chapter's start Page. */
  chapters(bookId: string): Promise<Chapter[]>;
  /** Everything the reader needs to show a Book, or why it can't be opened. Records it as last opened. */
  open(bookId: string): Promise<OpenOutcome>;
  /**
   * Save where the reader is in a Book: the CFI of the Screen's first character,
   * and whether a Page turn brought it there.
   */
  recordPosition(position: { bookId: string; cfi: string; cause: ScreenChange }): Promise<void>;
  /** A Book's Bookmarks, in the order their places come in the Book. */
  bookmarks(bookId: string): Promise<Bookmark[]>;
  /**
   * Bookmark the Screen starting at a CFI, keeping a snippet of its text.
   * Returns the Bookmark, or null when the Book isn't in the library.
   */
  addBookmark(bookmark: { bookId: string; cfi: string; text: string }): Promise<Bookmark | null>;
  /** Delete a Bookmark. */
  removeBookmark(bookmarkId: string): Promise<void>;
  /** File a Book as Finished; the reader offers this on its last Screen. */
  markFinished(bookId: string): Promise<void>;
  /** The user's Reading settings, the same for every Book. */
  readingSettings(): Promise<ReadingSettings>;
  /** Replace the Reading settings; later reads return them. */
  saveReadingSettings(settings: ReadingSettings): Promise<void>;
  /** A Book's cover image, or null when it has a Generated cover. */
  cover(bookId: string): Promise<Blob | null>;
  /** Close the library's storage connections. */
  close(): void;
  /** Delete this library and everything in it from this Device. */
  destroy(): Promise<void>;
}

export interface OpenLibraryOptions {
  /** Storage name; defaults to the app's library. Tests pass a unique one. */
  name?: string;
}

const DEFAULT_NAME = "margin";
const EPUB_TYPE = "application/epub+zip";

export async function openLibrary(options: OpenLibraryOptions = {}): Promise<Library> {
  const name = options.name ?? DEFAULT_NAME;
  const db = openDatabase(name);
  // Not awaited: some browsers answer with a permission prompt.
  void keepStorage().catch(() => {});
  const [, fileStore] = await Promise.all([db.open(), FileStore.open(name)]);

  // Writes run one after another, and every read waits for the writes asked
  // for before it, so callers needn't wait for a write before reading.
  let writes: Promise<unknown> = Promise.resolve();
  function write<T>(change: () => Promise<T>): Promise<T> {
    const done = writes.then(change);
    writes = done.catch(() => {});
    return done;
  }

  // Strictly increasing, so the order Books were opened in is never a tie.
  let lastStamp = 0;
  function stamp(): number {
    lastStamp = Math.max(Date.now(), lastStamp + 1);
    return lastStamp;
  }

  /** The Books not removed, with their progress. */
  async function listBooks(): Promise<{ record: BookRecord; book: Book }[]> {
    await writes;
    const [records, positions] = await Promise.all([
      db.books.filter((book) => book.removedAt === null).toArray(),
      db.readingPositions.toArray(),
    ]);
    const positionOf = new Map(positions.map((position) => [position.bookId, position]));
    return records.map((record) => ({
      record,
      book: toBook({ record, position: positionOf.get(record.id) }),
    }));
  }

  async function importFile(file: File): Promise<ImportOutcome> {
    let facts: BookFacts;
    try {
      facts = await inspectEpub(file);
    } catch (error) {
      if (error instanceof EpubRejection) {
        return { file: file.name, status: "failed", reason: error.code };
      }
      throw error;
    }
    if (await db.books.where("contentHash").equals(facts.contentHash).count()) {
      return { file: file.name, status: "failed", reason: "duplicate" };
    }
    const book = await addBook(file, facts);
    return { file: file.name, status: "added", book };
  }

  async function addBook(file: File, facts: BookFacts): Promise<Book> {
    const now = Date.now();
    const record: BookRecord = {
      id: crypto.randomUUID(),
      contentHash: facts.contentHash,
      title: facts.title ?? titleFromFilename(file.name),
      author: facts.author,
      language: facts.language,
      chapterCount: facts.chapters.length,
      pageCount: facts.pageCount,
      cover: facts.cover ? { kind: "image" } : generatedCover(facts.contentHash),
      coverType: facts.cover?.type ?? null,
      status: "NEW",
      favorite: false,
      addedAt: now,
      lastOpenedAt: null,
      finishedAt: null,
      updatedAt: now,
      removedAt: null,
    };

    // Files first, then the records in one transaction; undo the files if that fails.
    const bookKey = bookFileKey(facts.contentHash);
    const coverKey = coverFileKey(facts.contentHash);
    try {
      await fileStore.write(bookKey, file);
      if (facts.cover) await fileStore.write(coverKey, facts.cover);
      await db.transaction("rw", db.books, db.bookTexts, async () => {
        await db.books.add(record);
        await db.bookTexts.add({
          bookId: record.id,
          chapters: facts.chapters,
          positions: facts.positions,
        });
      });
    } catch (error) {
      await Promise.all([fileStore.delete(bookKey), fileStore.delete(coverKey)]);
      throw error;
    }
    return toBook({ record, position: undefined });
  }

  return {
    async books() {
      return (await listBooks())
        .sort((a, b) => a.record.addedAt - b.record.addedAt)
        .map(({ book }) => book);
    },
    async recent() {
      const opened = (await listBooks()).flatMap(({ record, book }) =>
        record.lastOpenedAt === null ? [] : [{ book, openedAt: record.lastOpenedAt }],
      );
      return opened.sort((a, b) => b.openedAt - a.openedAt).map(({ book }) => book);
    },
    async import(files) {
      const outcomes: ImportOutcome[] = [];
      for (const file of files) outcomes.push(await importFile(file));
      return outcomes;
    },
    async chapters(bookId) {
      return (await db.bookTexts.get(bookId))?.chapters ?? [];
    },
    async open(bookId) {
      await write(() =>
        db.transaction("rw", db.books, async () => {
          const record = await db.books.get(bookId);
          if (record && record.removedAt === null) {
            await db.books.update(bookId, { lastOpenedAt: stamp() });
          }
        }),
      );
      const [record, text, position] = await Promise.all([
        db.books.get(bookId),
        db.bookTexts.get(bookId),
        db.readingPositions.get(bookId),
      ]);
      if (!record || record.removedAt !== null || !text) {
        return { status: "failed", reason: "not-found" };
      }
      const file = await fileStore.read(bookFileKey(record.contentHash), EPUB_TYPE);
      if (!file) return { status: "failed", reason: "missing-file" };
      return {
        status: "opened",
        reading: readingBook({
          book: toBook({ record, position }),
          file,
          chapters: text.chapters,
          positions: text.positions,
          position: position?.cfi ?? null,
        }),
      };
    },
    recordPosition({ bookId, cfi, cause }) {
      return write(() =>
        db.transaction("rw", db.books, db.bookTexts, db.readingPositions, async () => {
          const [record, text, saved] = await Promise.all([
            db.books.get(bookId),
            db.bookTexts.get(bookId),
            db.readingPositions.get(bookId),
          ]);
          if (!record || record.removedAt !== null || !text) return;
          // Laying out again shows the Screen holding the saved position, which
          // may start earlier; keeping the saved CFI stops it drifting back.
          if (cause === "layout" && saved) return;
          const now = Date.now();
          const progress = progressAt(placeOf({ ...text, cfi }));
          await db.readingPositions.put({ bookId, cfi, ...progress, updatedAt: now });
          const status = statusAfter({ status: record.status, cause });
          if (status !== record.status) {
            await db.books.update(bookId, { status, finishedAt: null, updatedAt: now });
          }
        }),
      );
    },
    async bookmarks(bookId) {
      await writes;
      return inBookOrder(await db.bookmarks.where("bookId").equals(bookId).toArray());
    },
    addBookmark({ bookId, cfi, text }) {
      return write(() =>
        db.transaction("rw", db.books, db.bookTexts, db.bookmarks, async () => {
          const [record, bookText] = await Promise.all([
            db.books.get(bookId),
            db.bookTexts.get(bookId),
          ]);
          if (!record || record.removedAt !== null || !bookText) return null;
          const bookmark: Bookmark = {
            id: crypto.randomUUID(),
            bookId,
            cfi,
            page: placeOf({ ...bookText, cfi }).page,
            snippet: snippetOf(text),
            createdAt: Date.now(),
          };
          await db.bookmarks.add(bookmark);
          return bookmark;
        }),
      );
    },
    removeBookmark(bookmarkId) {
      return write(() => db.bookmarks.delete(bookmarkId));
    },
    markFinished(bookId) {
      return write(() =>
        db.transaction("rw", db.books, async () => {
          const record = await db.books.get(bookId);
          if (!record || record.removedAt !== null || record.status === "FINISHED") return;
          const now = Date.now();
          await db.books.update(bookId, { status: "FINISHED", finishedAt: now, updatedAt: now });
        }),
      );
    },
    async readingSettings() {
      await writes;
      return parseReadingSettings((await db.settings.get("reading"))?.value);
    },
    saveReadingSettings(settings) {
      return write(async () => {
        await db.settings.put({ key: "reading", value: { ...settings } });
      });
    },
    async cover(bookId) {
      const record = await db.books.get(bookId);
      if (!record?.coverType) return null;
      return fileStore.read(coverFileKey(record.contentHash), record.coverType);
    },
    close() {
      db.close();
    },
    async destroy() {
      await db.delete();
      await FileStore.remove(name);
    },
  };
}

function toBook({
  record,
  position,
}: {
  record: BookRecord;
  position: ReadingPositionRecord | undefined;
}): Book {
  const {
    id,
    contentHash,
    title,
    author,
    language,
    chapterCount,
    pageCount,
    cover,
    status,
    favorite,
    addedAt,
  } = record;
  return {
    id,
    contentHash,
    title,
    author,
    language,
    chapterCount,
    pageCount,
    cover,
    status,
    favorite,
    addedAt,
    progress: position
      ? { chapter: position.chapter, page: position.page, fraction: position.fraction }
      : null,
  };
}

/** Book status rules (see CONTEXT.md): a Page turn means the Book is being read. */
function statusAfter({ status, cause }: { status: BookStatus; cause: ScreenChange }): BookStatus {
  switch (cause) {
    case "page-turn":
      return "READING";
    // Jumping to a chapter or a Bookmark isn't reading on from the opening Screen.
    case "jump":
    case "layout":
      return status;
    default: {
      const _exhaustive: never = cause;
      return _exhaustive;
    }
  }
}

function titleFromFilename(filename: string): string {
  return filename.replace(/\.epub$/i, "").trim() || filename;
}

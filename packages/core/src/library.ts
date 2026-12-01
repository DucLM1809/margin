import { EpubRejection, inspectEpub, type BookFacts } from "@margin/epub";
import { generatedCover, type Book, type Chapter } from "./book";
import { readingBook, type OpenOutcome } from "./reading";
import {
  bookFileKey,
  coverFileKey,
  FileStore,
  keepStorage,
  openDatabase,
  type BookRecord,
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
  /** Import EPUB files one at a time, in order; one failure doesn't stop the rest. */
  import(files: readonly File[]): Promise<ImportOutcome[]>;
  /** A Book's table of contents with each chapter's start Page. */
  chapters(bookId: string): Promise<Chapter[]>;
  /** Everything the reader needs to show a Book, or why it can't be opened. */
  open(bookId: string): Promise<OpenOutcome>;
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
    return toBook(record);
  }

  return {
    async books() {
      const records = await db.books.filter((book) => book.removedAt === null).toArray();
      return records.sort((a, b) => a.addedAt - b.addedAt).map(toBook);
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
      const [record, text] = await Promise.all([db.books.get(bookId), db.bookTexts.get(bookId)]);
      if (!record || record.removedAt !== null || !text) {
        return { status: "failed", reason: "not-found" };
      }
      const file = await fileStore.read(bookFileKey(record.contentHash), EPUB_TYPE);
      if (!file) return { status: "failed", reason: "missing-file" };
      return {
        status: "opened",
        reading: readingBook({
          book: toBook(record),
          file,
          chapters: text.chapters,
          positions: text.positions,
        }),
      };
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

function toBook(record: BookRecord): Book {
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
  };
}

function titleFromFilename(filename: string): string {
  return filename.replace(/\.epub$/i, "").trim() || filename;
}

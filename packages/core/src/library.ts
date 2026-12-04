import { EpubRejection, inspectEpub, type BookFacts, type EpubRejectionCode } from "@margin/epub";
import { generatedCover, type Book, type BookStatus, type Chapter } from "./book";
import { latestHighlights, type BookDetail } from "./book-detail";
import { inBookOrder, snippetOf, type Bookmark } from "./bookmarks";
import { notesExport, type ExportScope, type NotesExport } from "./export";
import { featuredNote, somethingNew, type FinishedBook } from "./finished";
import {
  byLatestHighlight,
  inDrawingOrder,
  isHighlightId,
  noteOf,
  parseHighlight,
  type Highlight,
  type HighlightColour,
  type HighlightGroup,
  type HighlightId,
  type NewHighlight,
  type PlacedHighlight,
} from "./highlights";
import {
  placeOf,
  progressAt,
  readingBook,
  type OpenAt,
  type OpenOutcome,
  type ScreenChange,
} from "./reading";
import { parseReadingSettings, type ReadingSettings } from "./settings";
import {
  bookFileKey,
  coverFileKey,
  FileStore,
  keepStorage,
  openDatabase,
  type BookRecord,
  type BookTextRecord,
  type ReadingPositionRecord,
} from "./storage";

/**
 * Why a file did not become a Book: the EPUB's own problem, a file whose
 * content hash is already in the library, or something unforeseen, such as
 * the Device running out of space.
 */
export type ImportFailure = EpubRejectionCode | "duplicate" | "unexpected";

/** How one file's Import ended. */
export type ImportOutcome =
  | { file: string; status: "added"; book: Book }
  | { file: string; status: "failed"; reason: ImportFailure };

/** One file in the import queue, and how far its Import has got. */
export type QueuedImport = { id: string } & (
  | { file: string; status: "waiting" }
  /** `fraction` is the share of its chapters read so far, from 0 to 1, in steps of 0.01. */
  | { file: string; status: "reading"; fraction: number }
  | ImportOutcome
);

export interface Library {
  /** Every Book in the library, excluding removed ones, oldest first. */
  books(): Promise<Book[]>;
  /** The Books opened on this Device, the last opened first. */
  recent(): Promise<Book[]>;
  /**
   * Add EPUB files to the import queue and wait for them. The queue imports one
   * file at a time, in the order queued, and one failure doesn't stop the rest.
   * Files queued while the queue is idle start a new list of imports.
   */
  import(files: readonly File[]): Promise<ImportOutcome[]>;
  /** The import queue: every file of the current list of imports, in order. */
  imports(): readonly QueuedImport[];
  /**
   * Call `listener` with the import queue now and whenever it changes, until
   * the returned function is called.
   */
  onImportsChange(listener: (queue: readonly QueuedImport[]) => void): () => void;
  /** Take a failed file off the import queue; other files stay. */
  dismissImport(importId: string): void;
  /**
   * Take a Book off this Device: its file and cover are deleted and it leaves
   * the library, but its record (Book status, Favorite), Reading position,
   * Bookmarks and Highlights are kept. Importing a file with the same content brings it back
   * with all of them.
   */
  remove(bookId: string): Promise<void>;
  /** A Book's table of contents with each chapter's start Page; none once it is removed. */
  chapters(bookId: string): Promise<Chapter[]>;
  /**
   * Everything the Book detail page shows about a Book: its facts, Book status,
   * progress, contents, Highlight count and latest Highlights. Null when it is
   * Removed or isn't in the library.
   */
  bookDetail(bookId: string): Promise<BookDetail | null>;
  /**
   * Everything the Finished screen shows about a Book: its facts, Highlight
   * and Note counts, Featured note and New Books to start next. Null when it is
   * Removed or isn't in the library.
   */
  finishedBook(bookId: string): Promise<FinishedBook | null>;
  /**
   * Everything the reader needs to show a Book, or why it can't be opened.
   * Records it as last opened. Opened at its Reading position unless `at` says
   * otherwise: at a chapter, whose start becomes the Reading position, or at
   * the first Screen, which forgets the Reading position so the reader saves
   * the first Screen it shows. Neither changes Book status.
   */
  open(bookId: string, at?: OpenAt): Promise<OpenOutcome>;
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
  /**
   * A Book's Highlights, the oldest first: the order they are drawn in, so
   * where two overlap the newer is on top. Kept while the Book is removed.
   */
  highlights(bookId: string): Promise<Highlight[]>;
  /**
   * Highlight a text range (a range CFI) in a colour, keeping its text.
   * Returns the Highlight, or null when the Book isn't in the library.
   */
  addHighlight(highlight: NewHighlight): Promise<Highlight | null>;
  /**
   * Every Highlight in the library, grouped by Book, each placed on its Page
   * and in its chapter: the Books in the order of their most recent Highlight,
   * each Book's Highlights in the order of its text. Removed Books' Highlights
   * stay listed, flagged as removed. Books without Highlights are left out.
   */
  highlightsByBook(): Promise<HighlightGroup[]>;
  /**
   * Export the Highlights and Notes of every Book or of one, Removed Books'
   * included, as Markdown dated `date` on the Device's clock; null when there
   * are none to export. The app saves the file.
   */
  exportNotes(request: { scope: ExportScope; date: Date }): Promise<NotesExport | null>;
  /** Change a Highlight's colour; it keeps its place among the Highlights over and under it. */
  recolourHighlight(change: { highlightId: HighlightId; colour: HighlightColour }): Promise<void>;
  /** Delete a Highlight, and its Note with it. */
  deleteHighlight(highlightId: HighlightId): Promise<void>;
  /**
   * Write or edit the one Note on a Highlight, replacing any it had. A Note is
   * never blank: writing only whitespace clears it.
   */
  setNote(change: { highlightId: HighlightId; note: string }): Promise<void>;
  /** Clear a Highlight's Note, keeping the Highlight. */
  clearNote(highlightId: HighlightId): Promise<void>;
  /** File a Book as Finished; the reader offers this on its last Screen. */
  markFinished(bookId: string): Promise<void>;
  /** Make a Book a favorite, or stop it being one. */
  setFavorite(change: { bookId: string; favorite: boolean }): Promise<void>;
  /** The user's Reading settings, the same for every Book. */
  readingSettings(): Promise<ReadingSettings>;
  /** Replace the Reading settings; later reads return them. */
  saveReadingSettings(settings: ReadingSettings): Promise<void>;
  /**
   * Whether the reader is still owed the welcome: true on the first launch on
   * this Device, until the welcome is shown, unless the library already has Books.
   */
  needsWelcome(): Promise<boolean>;
  /** Record that the welcome has been shown, so later launches skip it. */
  markWelcomed(): Promise<void>;
  /** A Book's cover image, or null when it has a Generated cover or is removed. */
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

  // Strictly increasing, so the order Books were added or opened in is never a tie.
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

  // The import queue: a new array on every change, so subscribers can keep snapshots.
  let queue: readonly QueuedImport[] = [];
  const queueListeners = new Set<(queue: readonly QueuedImport[]) => void>();
  // Files import one after another, across calls to import().
  let importing: Promise<unknown> = Promise.resolve();

  function setQueue(next: readonly QueuedImport[]): void {
    queue = next;
    for (const listener of queueListeners) listener(queue);
  }

  function updateQueued(item: QueuedImport): void {
    setQueue(queue.map((queued) => (queued.id === item.id ? item : queued)));
  }

  function isUnderWay(item: QueuedImport): boolean {
    return item.status === "waiting" || item.status === "reading";
  }

  async function runImport({ id, file }: { id: string; file: File }): Promise<ImportOutcome> {
    let reported = 0;
    updateQueued({ id, file: file.name, status: "reading", fraction: reported });
    const outcome = await importFile({
      file,
      onProgress: (fraction) => {
        // Whole percents only, so a long Book doesn't flood subscribers.
        const rounded = Math.floor(fraction * 100) / 100;
        if (rounded <= reported) return;
        reported = rounded;
        updateQueued({ id, file: file.name, status: "reading", fraction: rounded });
      },
    }).catch((): ImportOutcome => ({ file: file.name, status: "failed", reason: "unexpected" }));
    updateQueued({ id, ...outcome });
    return outcome;
  }

  async function importFile({
    file,
    onProgress,
  }: {
    file: File;
    onProgress: (fraction: number) => void;
  }): Promise<ImportOutcome> {
    let facts: BookFacts;
    try {
      facts = await inspectEpub(file, { onProgress });
    } catch (error) {
      if (error instanceof EpubRejection) {
        return { file: file.name, status: "failed", reason: error.code };
      }
      throw error;
    }
    // A write, so a Remove can't delete the files of a Book being brought back.
    return write(async () => {
      const existing = await db.books.where("contentHash").equals(facts.contentHash).first();
      if (existing?.removedAt === null) {
        return { file: file.name, status: "failed", reason: "duplicate" };
      }
      const book = existing
        ? await restoreBook({ record: existing, file, facts })
        : await addBook({ file, facts });
      return { file: file.name, status: "added", book };
    });
  }

  /**
   * Store a Book's file and cover, then run `commit`; if anything fails,
   * delete the files again.
   */
  async function storeFiles<T>({
    file,
    facts,
    commit,
  }: {
    file: File;
    facts: BookFacts;
    commit: () => Promise<T>;
  }): Promise<T> {
    const bookKey = bookFileKey(facts.contentHash);
    const coverKey = coverFileKey(facts.contentHash);
    try {
      await fileStore.write(bookKey, file);
      if (facts.cover) await fileStore.write(coverKey, facts.cover);
      return await commit();
    } catch (error) {
      await Promise.all([fileStore.delete(bookKey), fileStore.delete(coverKey)]);
      throw error;
    }
  }

  /** Bring back a removed Book, with everything kept for it, from a file with its content. */
  function restoreBook({
    record,
    file,
    facts,
  }: {
    record: BookRecord;
    file: File;
    facts: BookFacts;
  }): Promise<Book> {
    return storeFiles({
      file,
      facts,
      commit: () =>
        db.transaction("rw", db.books, db.readingPositions, async () => {
          const restored: BookRecord = { ...record, removedAt: null, updatedAt: Date.now() };
          await db.books.put(restored);
          return toBook({ record: restored, position: await db.readingPositions.get(record.id) });
        }),
    });
  }

  async function addBook({ file, facts }: { file: File; facts: BookFacts }): Promise<Book> {
    // Strictly increasing, so the order Books were added in is never a tie.
    const now = stamp();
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

    await storeFiles({
      file,
      facts,
      commit: () =>
        db.transaction("rw", db.books, db.bookTexts, async () => {
          await db.books.add(record);
          await db.bookTexts.add({
            bookId: record.id,
            chapters: facts.chapters,
            positions: facts.positions,
          });
        }),
    });
    return toBook({ record, position: undefined });
  }

  /** Move a Book's Reading position to where opening it `at` asks; the Reading position asks for no move. */
  async function moveReadingPosition({
    bookId,
    text,
    at,
  }: {
    bookId: string;
    text: BookTextRecord;
    at: OpenAt;
  }): Promise<void> {
    switch (at.kind) {
      case "reading-position":
        return;
      case "start":
        await db.readingPositions.delete(bookId);
        return;
      case "chapter": {
        const chapter = text.chapters[at.chapter - 1];
        if (!chapter) return;
        const progress = progressAt(placeOf({ ...text, cfi: chapter.start }));
        await db.readingPositions.put({
          bookId,
          cfi: chapter.start,
          ...progress,
          updatedAt: Date.now(),
        });
        return;
      }
      default: {
        const _exhaustive: never = at;
        return _exhaustive;
      }
    }
  }

  /** Every Highlight, grouped by Book and placed (see `highlightsByBook`). */
  async function highlightGroups(): Promise<HighlightGroup[]> {
    await writes;
    const rows: unknown[] = await db.highlights.toArray();
    const byBook = new Map<string, Highlight[]>();
    for (const highlight of rows.flatMap((row) => parseHighlight(row) ?? [])) {
      byBook.set(highlight.bookId, [...(byBook.get(highlight.bookId) ?? []), highlight]);
    }
    const bookIds = [...byBook.keys()];
    const [records, texts] = await Promise.all([
      db.books.bulkGet(bookIds),
      db.bookTexts.bulkGet(bookIds),
    ]);
    const groups = bookIds.flatMap((bookId, index): HighlightGroup[] => {
      const record = records[index];
      const highlights = byBook.get(bookId);
      if (!record || !highlights) return [];
      const text = texts[index];
      const placed = highlights.map((highlight) => placeHighlight({ highlight, text }));
      return [
        {
          book: { id: record.id, title: record.title, author: record.author },
          removed: record.removedAt !== null,
          highlights: inBookOrder(placed),
        },
      ];
    });
    return byLatestHighlight(groups);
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
    import(files) {
      const queued = files.map((file) => ({ id: crypto.randomUUID(), file }));
      const kept = queue.some(isUnderWay) ? queue : [];
      setQueue([
        ...kept,
        ...queued.map(({ id, file }): QueuedImport => ({ id, file: file.name, status: "waiting" })),
      ]);
      const done = importing.then(async () => {
        const outcomes: ImportOutcome[] = [];
        for (const item of queued) outcomes.push(await runImport(item));
        return outcomes;
      });
      importing = done.catch(() => {});
      return done;
    },
    imports() {
      return queue;
    },
    onImportsChange(listener) {
      queueListeners.add(listener);
      listener(queue);
      return () => queueListeners.delete(listener);
    },
    dismissImport(importId) {
      if (!queue.some((item) => item.id === importId && item.status === "failed")) return;
      setQueue(queue.filter((item) => item.id !== importId));
    },
    remove(bookId) {
      return write(async () => {
        const removed = await db.transaction("rw", db.books, async () => {
          const record = await db.books.get(bookId);
          if (!record || record.removedAt !== null) return null;
          const now = Date.now();
          await db.books.update(bookId, { removedAt: now, updatedAt: now });
          return record;
        });
        if (!removed) return;
        await Promise.all([
          fileStore.delete(bookFileKey(removed.contentHash)),
          fileStore.delete(coverFileKey(removed.contentHash)),
        ]);
      });
    },
    async chapters(bookId) {
      await writes;
      const [record, text] = await Promise.all([db.books.get(bookId), db.bookTexts.get(bookId)]);
      if (record && record.removedAt !== null) return [];
      return text?.chapters ?? [];
    },
    async bookDetail(bookId) {
      await writes;
      const [record, text, position, rows] = await Promise.all([
        db.books.get(bookId),
        db.bookTexts.get(bookId),
        db.readingPositions.get(bookId),
        db.highlights.where("bookId").equals(bookId).toArray(),
      ]);
      if (!record || record.removedAt !== null) return null;
      const highlights = rows.flatMap((row: unknown) => parseHighlight(row) ?? []);
      return {
        book: toBook({ record, position }),
        chapters: text?.chapters ?? [],
        highlightCount: highlights.length,
        latestHighlights: latestHighlights(
          highlights.map((highlight) => placeHighlight({ highlight, text })),
        ),
      };
    },
    async finishedBook(bookId) {
      await writes;
      const [books, text, rows] = await Promise.all([
        listBooks(),
        db.bookTexts.get(bookId),
        db.highlights.where("bookId").equals(bookId).toArray(),
      ]);
      const book = books.find(({ record }) => record.id === bookId)?.book;
      if (!book) return null;
      const highlights = rows.flatMap((row: unknown) => parseHighlight(row) ?? []);
      const featured = featuredNote(
        highlights.map((highlight) => placeHighlight({ highlight, text })),
      );
      return {
        book,
        highlightCount: highlights.length,
        noteCount: highlights.filter(({ note }) => note !== null).length,
        featuredNote: featured,
        somethingNew: somethingNew(books.map((listed) => listed.book)),
      };
    },
    async open(bookId, at = { kind: "reading-position" }) {
      await write(() =>
        db.transaction("rw", db.books, db.bookTexts, db.readingPositions, async () => {
          const [record, text] = await Promise.all([
            db.books.get(bookId),
            db.bookTexts.get(bookId),
          ]);
          if (!record || record.removedAt !== null) return;
          await db.books.update(bookId, { lastOpenedAt: stamp() });
          if (text) await moveReadingPosition({ bookId, text, at });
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
      const book = toBook({ record, position });
      const file = await fileStore.read(bookFileKey(record.contentHash), EPUB_TYPE);
      if (!file) return { status: "failed", reason: "missing-file", book };
      return {
        status: "opened",
        reading: readingBook({
          book,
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
    async highlights(bookId) {
      await writes;
      const rows: unknown[] = await db.highlights.where("bookId").equals(bookId).toArray();
      return inDrawingOrder(rows.flatMap((row) => parseHighlight(row) ?? []));
    },
    highlightsByBook: highlightGroups,
    async exportNotes({ scope, date }) {
      return notesExport({ groups: await highlightGroups(), scope, date });
    },
    addHighlight({ bookId, cfi, colour, text }) {
      return write(() =>
        db.transaction("rw", db.books, db.highlights, async () => {
          const record = await db.books.get(bookId);
          if (!record || record.removedAt !== null) return null;
          const id = crypto.randomUUID();
          // randomUUID always makes one; the check gives it its type.
          if (!isHighlightId(id)) return null;
          const now = stamp();
          const highlight: Highlight = {
            id,
            bookId,
            cfi,
            colour,
            text,
            note: null,
            createdAt: now,
            updatedAt: now,
          };
          await db.highlights.add(highlight);
          return highlight;
        }),
      );
    },
    recolourHighlight({ highlightId, colour }) {
      return write(async () => {
        await db.highlights.update(highlightId, { colour, updatedAt: stamp() });
      });
    },
    deleteHighlight(highlightId) {
      // The Note lives on the Highlight's row, so it goes with it.
      return write(() => db.highlights.delete(highlightId));
    },
    setNote({ highlightId, note }) {
      return write(async () => {
        await db.highlights.update(highlightId, { note: noteOf(note), updatedAt: stamp() });
      });
    },
    clearNote(highlightId) {
      return write(async () => {
        await db.highlights.update(highlightId, { note: null, updatedAt: stamp() });
      });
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
    setFavorite({ bookId, favorite }) {
      return write(() =>
        db.transaction("rw", db.books, async () => {
          const record = await db.books.get(bookId);
          if (!record || record.removedAt !== null || record.favorite === favorite) return;
          await db.books.update(bookId, { favorite, updatedAt: Date.now() });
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
    async needsWelcome() {
      await writes;
      const [welcomed, books] = await Promise.all([
        db.settings.get("welcomed"),
        db.books.filter((book) => book.removedAt === null).count(),
      ]);
      return welcomed === undefined && books === 0;
    },
    markWelcomed() {
      return write(async () => {
        await db.settings.put({ key: "welcomed", value: true });
      });
    },
    async cover(bookId) {
      await writes;
      const record = await db.books.get(bookId);
      if (!record || record.removedAt !== null || !record.coverType) return null;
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

/** A Highlight with its Page and chapter, or no place when the Book's text record is missing. */
function placeHighlight({
  highlight,
  text,
}: {
  highlight: Highlight;
  text: BookTextRecord | undefined;
}): PlacedHighlight {
  if (!text) return { ...highlight, place: null };
  const { page, chapter } = placeOf({ ...text, cfi: highlight.cfi });
  return { ...highlight, place: { page, chapter: chapter?.number ?? null } };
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

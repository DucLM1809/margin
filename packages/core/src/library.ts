import {
  openAccount,
  type AccountState,
  type DeleteAccountOutcome,
  type SignInLinkOutcome,
  type SignInOutcome,
} from "./account";
import { accountDevices, type DeviceSignOutOutcome, type DevicesOutcome } from "./account-devices";
import { API_BASE_PATH } from "./api";
import type { DeviceId, EmailAddress } from "./api/auth";
import { describeDevice } from "./device";
import { EpubRejection, inspectEpub, type BookFacts, type EpubRejectionCode } from "@margin/epub";
import {
  inspectPdf,
  isPdf,
  PdfEngineNotLoaded,
  PdfRejection,
  type PdfFacts,
  type PdfRejectionCode,
} from "@margin/pdf";
import {
  generatedCover,
  type Book,
  type BookStatus,
  type ContentsEntry,
  type LastRead,
} from "./book";
import { latestHighlights, type BookDetail } from "./book-detail";
import { inBookOrder, snippetOf, type Bookmark } from "./bookmarks";
import { locationOf, storedKind, type BookLocation, type TextRange } from "./locations";
import { notesExport, type ExportScope, type NotesExport } from "./export";
import { featuredNote, somethingNew, type FinishedBook } from "./finished";
import {
  byLatestHighlight,
  inDrawingOrder,
  isHighlightId,
  noteOf,
  parseHighlight,
  parseStoredPlace,
  type Highlight,
  type HighlightColour,
  type HighlightGroup,
  type HighlightId,
  type HighlightPlace,
  type NewHighlight,
  type PlacedHighlight,
} from "./highlights";
import {
  epubReading,
  highlightPlace,
  pdfReading,
  placeOf,
  placeOnPage,
  progressAt,
  type OpenAt,
  type OpenOutcome,
  type ScreenChange,
  type ScreenPlace,
} from "./reading";
import type { PendingChange } from "./pending-changes";
import {
  parseDeviceReadingSettings,
  parseSharedReadingSettings,
  readingSettingsOf,
  SHARED_READING_SETTINGS,
  type ReadingSettings,
} from "./settings";
import { startSync, type SyncedChange, type SyncOutcome, type SyncStatus } from "./sync";
import {
  bookFileKey,
  coverFileKey,
  epubTextOf,
  FileStore,
  isChangeSent,
  isDeleted,
  keepStorage,
  openDatabase,
  type BookRecord,
  type BookTextRecord,
  type FieldChange,
  isHere,
  isListed,
  isSupportedKind,
  readablePosition,
  type ReadingPositionRecord,
} from "./storage";

/**
 * Why a file did not become a Book: the EPUB's or PDF's own problem, a file whose
 * content hash is already in the library, a PDF engine that didn't load, or
 * something unforeseen, such as the Device running out of space.
 */
export type ImportFailure =
  EpubRejectionCode | PdfRejectionCode | "duplicate" | "engine-not-loaded" | "unexpected";

/** How one file's Import ended. */
export type ImportOutcome =
  | { file: string; status: "added"; book: Book }
  | { file: string; status: "failed"; reason: ImportFailure };

/** One file in the import queue, and how far its Import has got. */
export type QueuedImport = { id: string } & (
  | { file: string; status: "waiting" }
  /** `fraction` is the share of its chapters (in a PDF, Pages) read so far, from 0 to 1, in steps of 0.01. */
  | { file: string; status: "reading"; fraction: number }
  | ImportOutcome
);

export function isUnderWay(item: QueuedImport): boolean {
  return item.status === "waiting" || item.status === "reading";
}

export interface Library {
  /** Every Book on this Device, oldest first: not Removed, nor Not on this Device. */
  books(): Promise<Book[]>;
  /**
   * The Books Not on this Device (Removed here, or imported only elsewhere)
   * that another of the Account's Devices still holds, oldest first, each
   * with its Generated cover (no cover image travels) and progress; none
   * while this Device isn't signed in. They can't be read until their file
   * is imported here.
   */
  booksOnOtherDevices(): Promise<Book[]>;
  /**
   * The Books read lately: opened on this Device, or read on another of the
   * Account's; the one opened or read last, here or there, first.
   */
  recent(): Promise<Book[]>;
  /**
   * Add EPUB and PDF files to the import queue and wait for them. The queue imports one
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
   * with all of them. Other Devices that hold its file still do: while one
   * does, it is among `booksOnOtherDevices` here.
   */
  remove(bookId: string): Promise<void>;
  /** A Book's table of contents with each chapter's start Page; none once it is removed. */
  chapters(bookId: string): Promise<ContentsEntry[]>;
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
   * Save where the reader is in a Book: where the Screen's first character is,
   * and whether a Page turn brought it there. A location of another kind than
   * the Book's is not saved.
   */
  recordPosition(position: { bookId: string; cause: ScreenChange } & BookLocation): Promise<void>;
  /** A Book's Bookmarks, in the order their places come in the Book. */
  bookmarks(bookId: string): Promise<Bookmark[]>;
  /**
   * Bookmark the Screen starting at a location, keeping a snippet of its text.
   * Returns the Bookmark, or null when the Book isn't in the library or the
   * location is of another kind than the Book's.
   */
  addBookmark(bookmark: { bookId: string; text: string } & BookLocation): Promise<Bookmark | null>;
  /** Delete a Bookmark. */
  removeBookmark(bookmarkId: string): Promise<void>;
  /**
   * A Book's Highlights, the oldest first: the order they are drawn in, so
   * where two overlap the newer is on top. Kept while the Book is removed.
   */
  highlights(bookId: string): Promise<Highlight[]>;
  /**
   * Highlight a text range in a Book in a colour, keeping its text. Returns the
   * Highlight, or null when the Book isn't in the library or the range is of
   * another kind than the Book's.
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
  /**
   * The user's Reading settings, the same for every Book: the theme,
   * typeface and page-turn style shared across the Account's Devices, and
   * this Device's own text size, line spacing and margins.
   */
  readingSettings(): Promise<ReadingSettings>;
  /**
   * Change some Reading settings, the rest staying as they are; later reads
   * return them. Only the settings given change, so a value read before Sync
   * brought a newer one is never saved over it. A change to a shared one is
   * a change to sync; this Device's own never sync.
   */
  saveReadingSettings(change: Partial<ReadingSettings>): Promise<void>;
  /**
   * Whether the reader is still owed the welcome: true on the first launch on
   * this Device, until the welcome is shown, unless the library already has Books.
   */
  needsWelcome(): Promise<boolean>;
  /** Record that the welcome has been shown, so later launches skip it. */
  markWelcomed(): Promise<void>;
  /**
   * Whether this Device is signed in to an Account, and as which address.
   * Read from this Device when the library opens; `checkAccount` asks the API.
   */
  account(): AccountState;
  /**
   * Call `listener` with the Account state now and whenever it changes, until
   * the returned function is called.
   */
  onAccountChange(listener: (state: AccountState) => void): () => void;
  /**
   * Email a sign-in link to an address; it works once, for 15 minutes. The
   * answer is the same whether or not the address has an Account yet.
   */
  requestSignInLink(email: string): Promise<SignInLinkOutcome>;
  /** The address a sign-in link was last sent to from this Device, until it signs in. */
  signInAddress(): Promise<EmailAddress | null>;
  /**
   * Sign in with the token of a link sent to the reader's email, registering
   * this Device on the Account (made on its first sign-in).
   */
  completeSignIn(token: string): Promise<SignInOutcome>;
  /**
   * Ask the API whether this Device is still signed in, renewing its session.
   * A Device whose session has ended (signed out elsewhere) becomes signed
   * out; one that can't reach the API stays as it was. The library also does
   * this when it opens.
   */
  checkAccount(): Promise<AccountState>;
  /**
   * Take this Device off its Account. Every Book, Highlight, Note, Bookmark
   * and Reading position stays on the Device.
   */
  signOut(): Promise<void>;
  /**
   * The Account's signed-in Devices, as the API knows them: each named as it
   * introduced itself ("Chrome on Mac"), with its kind and when it last
   * synced; this one first and marked, then the one that synced last.
   */
  devices(): Promise<DevicesOutcome>;
  /**
   * Sign another of the Account's Devices out. It learns on its next
   * request to the API, and keeps everything on it.
   */
  signOutDevice(deviceId: DeviceId): Promise<DeviceSignOutOutcome>;
  /**
   * Delete the Account: the server's copy of its Books, Reading positions,
   * Highlights, Notes and Bookmarks is erased and every Device is signed out,
   * this one at once and the others on their next request to the API. Every
   * record stays on each Device; signing in again with the address starts a
   * new, empty Account, into which each Device's library merges.
   */
  deleteAccount(): Promise<DeleteAccountOutcome>;
  /** A Book's cover image, or null when it has a Generated cover or is removed. */
  cover(bookId: string): Promise<Blob | null>;
  /**
   * The changes made on this Device that Sync hasn't sent yet, in the order
   * they were made: one for each record that syncs that a write changes (a
   * Page turn that also starts a Book records its Reading position and its
   * Book status). Records stored before changes were kept aren't listed.
   */
  pendingChanges(): Promise<PendingChange[]>;
  /**
   * Sync now: send the changes made here and receive those made on the
   * Account's other Devices, after any run already under way. Sync also runs
   * on its own while signed in: when something here changes, every 5 seconds
   * while the tab is visible, and when the window regains focus or the
   * network returns; never while the Sync switch is off.
   */
  syncNow(): Promise<SyncOutcome>;
  /** What Sync is doing on this Device now. */
  syncStatus(): SyncStatus;
  /**
   * Call `listener` with the Sync status now and whenever it changes, until
   * the returned function is called.
   */
  onSyncStatusChange(listener: (status: SyncStatus) => void): () => void;
  /**
   * Turn Sync on or off on this Device; it stays so when the library is
   * reopened. Off, nothing is sent or received, and changes made here keep
   * being recorded; turned on, Sync catches up at once.
   */
  setSyncSwitch(on: boolean): Promise<void>;
  /**
   * Call `listener` whenever Sync changes something here: a Book from another
   * Device, a Book taking the id the Account knows it by, a Reading position
   * recorded on another Device, or a shared Reading setting changed there.
   * Until the returned function is called.
   */
  onSyncedChanges(listener: (changes: readonly SyncedChange[]) => void): () => void;
  /** Close the library's storage connections, and stop syncing. */
  close(): void;
  /** Delete this library and everything in it from this Device. */
  destroy(): Promise<void>;
}

export interface OpenLibraryOptions {
  /** Storage name; defaults to the app's library. Tests pass a unique one. */
  name?: string;
  /** Where the API is; defaults to its base path on this origin (ADR-0006). */
  apiBase?: string;
}

const DEFAULT_NAME = "margin";
const FILE_TYPE = { epub: "application/epub+zip", pdf: "application/pdf" } as const;

type ImportedFacts = ({ kind: "epub" } & BookFacts) | ({ kind: "pdf" } & PdfFacts);

async function inspectFile({
  file,
  onProgress,
}: {
  file: File;
  onProgress: (fraction: number) => void;
}): Promise<ImportedFacts> {
  return (await isPdf(file))
    ? { kind: "pdf", ...(await inspectPdf(file, { onProgress })) }
    : { kind: "epub", ...(await inspectEpub(file, { onProgress })) };
}

function textRecordOf({ bookId, facts }: { bookId: string; facts: ImportedFacts }): BookTextRecord {
  switch (facts.kind) {
    case "epub":
      return { bookId, kind: "epub", chapters: facts.chapters, positions: facts.positions };
    case "pdf":
      return { bookId, kind: "pdf", chapters: facts.chapters };
    default: {
      const _exhaustive: never = facts;
      return _exhaustive;
    }
  }
}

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

  const { account, session } = await openAccount({
    db,
    apiBase: options.apiBase ?? API_BASE_PATH,
    device: describeDevice(navigator),
    write,
  });
  // Renew the session in the background: the library works without it.
  void account.checkAccount().catch(() => {});
  const sync = await startSync({
    db,
    name,
    session,
    onAccountChange: (listener) =>
      account.onAccountChange((state) => listener(state.status === "signed-in")),
    write,
  });

  // Strictly increasing, so the order Books were added or opened in is never a tie.
  let lastStamp = 0;
  function stamp(): number {
    lastStamp = Math.max(Date.now(), lastStamp + 1);
    return lastStamp;
  }

  async function listBooks(
    isPicked: (record: BookRecord) => boolean = isListed,
  ): Promise<{ record: BookRecord; book: Book }[]> {
    await writes;
    const [records, positions] = await Promise.all([
      db.books.filter(isPicked).toArray(),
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
    let facts: ImportedFacts;
    try {
      facts = await inspectFile({ file, onProgress });
    } catch (error) {
      if (error instanceof EpubRejection || error instanceof PdfRejection) {
        return { file: file.name, status: "failed", reason: error.code };
      }
      if (error instanceof PdfEngineNotLoaded) {
        return { file: file.name, status: "failed", reason: "engine-not-loaded" };
      }
      throw error;
    }
    // A write, so a Remove can't delete the files of a Book being brought back.
    return write(async () => {
      const existing = await db.books.where("contentHash").equals(facts.contentHash).first();
      if (existing && isHere(existing)) {
        return { file: file.name, status: "failed", reason: "duplicate" };
      }
      if (existing) {
        const book = await restoreBook({ record: existing, file, facts });
        sync.changed("now");
        return { file: file.name, status: "added", book };
      }
      const book = await addBook({ file, facts });
      sync.changed("now");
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
    facts: ImportedFacts;
    commit: () => Promise<T>;
  }): Promise<T> {
    const bookKey = bookFileKey(facts);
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
    facts: ImportedFacts;
  }): Promise<Book> {
    return storeFiles({
      file,
      facts,
      commit: () =>
        db.transaction("rw", db.books, db.bookTexts, db.readingPositions, db.outbox, async () => {
          // A Book from another Device has no text or cover here yet.
          const now = Date.now();
          const restored: BookRecord = {
            ...record,
            // Its file, imported here, says what it is, whatever kind another Device said.
            kind: facts.kind,
            cover: facts.cover ? { kind: "image" } : generatedCover(facts.contentHash),
            coverType: facts.cover?.type ?? null,
            presence: { kind: "here" },
            updatedAt: now,
          };
          await db.books.put(restored);
          await db.outbox.add({ entity: "book", id: record.id, kind: "held", at: now });
          await db.bookTexts.put(textRecordOf({ bookId: record.id, facts }));
          return toBook({ record: restored, position: await db.readingPositions.get(record.id) });
        }),
    });
  }

  async function addBook({ file, facts }: { file: File; facts: ImportedFacts }): Promise<Book> {
    // Strictly increasing, so the order Books were added in is never a tie.
    const now = stamp();
    const record: BookRecord = {
      id: crypto.randomUUID(),
      contentHash: facts.contentHash,
      kind: facts.kind,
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
      // Unchanged: a Favorite or status changed on any Device wins over them.
      fieldChanges: {
        favorite: { at: 0, madeOn: { kind: "this-device" } },
        status: { at: 0, madeOn: { kind: "this-device" } },
      },
      presence: { kind: "here" },
      onOtherDevices: false,
    };

    await storeFiles({
      file,
      facts,
      commit: () =>
        db.transaction("rw", db.books, db.bookTexts, db.outbox, async () => {
          await db.books.add(record);
          await db.outbox.add({ entity: "book", id: record.id, kind: "put", at: now });
          await db.bookTexts.add(textRecordOf({ bookId: record.id, facts }));
        }),
    });
    return toBook({ record, position: undefined });
  }

  /**
   * Record a Reading position on this Device as a change to sync; call inside
   * a transaction over readingPositions and outbox.
   */
  async function savePosition({
    bookId,
    location,
    place,
    at,
  }: {
    bookId: string;
    location: BookLocation;
    place: ScreenPlace;
    at: number;
  }): Promise<void> {
    await db.readingPositions.put({
      bookId,
      ...progressAt(place),
      ...location,
      updatedAt: at,
      recordedOn: { kind: "this-device" },
    });
    await db.outbox.add({ entity: "readingPosition", id: bookId, kind: "put", at });
  }

  /** Move a Book's Reading position to where opening it `at` asks; the Reading position asks for no move. */
  async function moveReadingPosition({
    record,
    text,
    at,
  }: {
    record: BookRecord;
    text: BookTextRecord;
    at: OpenAt;
  }): Promise<void> {
    const bookId = record.id;
    switch (at.kind) {
      case "reading-position":
        return;
      case "start":
        // Not a change to sync: the reader saves the first Screen it shows,
        // and that Reading position is the one that syncs.
        await db.readingPositions.delete(bookId);
        return;
      case "chapter": {
        const location = chapterStart({ text, chapter: at.chapter });
        const place = location && placeIn({ record, text, location });
        if (place) await savePosition({ bookId, location, place, at: Date.now() });
        return;
      }
      default: {
        const _exhaustive: never = at;
        return _exhaustive;
      }
    }
  }

  /** Change a Book's status, recording the change to sync; call inside a transaction over books and outbox. */
  async function changeStatus({
    bookId,
    status,
    finishedAt,
    at,
  }: {
    bookId: string;
    status: BookStatus;
    finishedAt: number | null;
    at: number;
  }): Promise<void> {
    await db.books.update(bookId, {
      status,
      finishedAt,
      updatedAt: at,
      "fieldChanges.status": { at, madeOn: { kind: "this-device" } },
    });
    await db.outbox.add({ entity: "book", id: bookId, kind: "status", at });
  }

  /**
   * Change one thing about a Highlight that isn't deleted, recording when, as
   * a change to sync unless it is an earlier Account's: its colour, its Note,
   * or deleting it (a tombstone).
   */
  async function changeHighlight({
    highlightId,
    change,
  }: {
    highlightId: HighlightId;
    change: HighlightChange;
  }): Promise<void> {
    const changed = await write(() =>
      db.transaction("rw", db.highlights, db.outbox, async () => {
        const record = await db.highlights.get(highlightId);
        if (!record || isDeleted(record)) return false;
        const at = stamp();
        await db.highlights.update(highlightId, { updatedAt: at, ...updateFor({ change, at }) });
        if (isChangeSent(record)) {
          await db.outbox.add({ entity: "highlight", id: highlightId, kind: change.kind, at });
        }
        return true;
      }),
    );
    if (changed) sync.changed("now");
  }

  /** Every Highlight, grouped by Book and placed (see `highlightsByBook`). */
  async function highlightGroups(): Promise<HighlightGroup[]> {
    await writes;
    const byBook = new Map<string, StoredHighlight[]>();
    for (const live of readHighlights(await db.highlights.toArray())) {
      const { bookId } = live.highlight;
      byBook.set(bookId, [...(byBook.get(bookId) ?? []), live]);
    }
    const bookIds = [...byBook.keys()];
    const [records, texts] = await Promise.all([
      db.books.bulkGet(bookIds),
      db.bookTexts.bulkGet(bookIds),
    ]);
    const groups = bookIds.flatMap((bookId, index): HighlightGroup[] => {
      const record = records[index];
      const live = byBook.get(bookId);
      if (!record || !live) return [];
      const placed = placeHighlights({ live, text: texts[index] });
      return [
        {
          book: { id: record.id, title: record.title, author: record.author },
          removed: !isHere(record),
          highlights: inBookOrder(placed),
        },
      ];
    });
    return byLatestHighlight(groups);
  }

  return {
    ...account,
    ...accountDevices(session),
    async books() {
      return inAddedOrder(await listBooks());
    },
    async booksOnOtherDevices() {
      if (account.account().status !== "signed-in") return [];
      const listed = await listBooks(
        (record) => isSupportedKind(record.kind) && !isHere(record) && record.onOtherDevices,
      );
      return inAddedOrder(listed).map((book) => ({
        ...book,
        cover: generatedCover(book.contentHash),
      }));
    },
    async recent() {
      const read = (await listBooks()).flatMap(({ record, book }) => {
        const at = lastReadAt({ record, lastRead: book.lastRead });
        return at === null ? [] : [{ book, at }];
      });
      return read.sort((a, b) => b.at - a.at).map(({ book }) => book);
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
    async remove(bookId) {
      const removed = await write(async () => {
        const record = await db.transaction("rw", db.books, db.outbox, async () => {
          const stored = await db.books.get(bookId);
          if (!stored || !isListed(stored)) return null;
          const now = Date.now();
          await db.books.update(bookId, { presence: { kind: "removed", at: now }, updatedAt: now });
          // A Book this version can't open was never held here: nothing to tell other Devices.
          if (!isHere(stored)) return null;
          await db.outbox.add({ entity: "book", id: bookId, kind: "held", at: now });
          return stored;
        });
        if (!record) return false;
        await Promise.all([
          fileStore.delete(bookFileKey(record)),
          fileStore.delete(coverFileKey(record.contentHash)),
        ]);
        return true;
      });
      if (removed) sync.changed("now");
    },
    async chapters(bookId) {
      await writes;
      const [record, text] = await Promise.all([db.books.get(bookId), db.bookTexts.get(bookId)]);
      if (record && !isHere(record)) return [];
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
      if (!record || !isListed(record)) return null;
      const highlights = placeHighlights({ live: readHighlights(rows), text });
      return {
        book: toBook({ record, position }),
        chapters: text?.chapters ?? [],
        highlightCount: highlights.length,
        latestHighlights: latestHighlights(highlights),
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
      const highlights = placeHighlights({ live: readHighlights(rows), text });
      const featured = featuredNote(highlights);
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
        db.transaction("rw", db.books, db.bookTexts, db.readingPositions, db.outbox, async () => {
          const [record, text] = await Promise.all([
            db.books.get(bookId),
            db.bookTexts.get(bookId),
          ]);
          if (!record || !isHere(record)) return;
          await db.books.update(bookId, { lastOpenedAt: stamp() });
          if (text) await moveReadingPosition({ record, text, at });
        }),
      );
      if (at.kind === "chapter") sync.changed("soon");
      const [record, text, stored] = await Promise.all([
        db.books.get(bookId),
        db.bookTexts.get(bookId),
        db.readingPositions.get(bookId),
      ]);
      const position = readablePosition(stored);
      if (!record || !isListed(record)) return { status: "failed", reason: "not-found" };
      const book = toBook({ record, position });
      if (book.kind === "unsupported") return { status: "failed", reason: "unsupported", book };
      if (!text) return { status: "failed", reason: "not-found" };
      const file = await fileStore.read(bookFileKey(record), FILE_TYPE[book.kind]);
      if (!file) return { status: "failed", reason: "missing-file", book };
      if (book.kind === "pdf" && text.kind === "pdf") {
        const { chapters } = text;
        const at = position?.kind === "pdf" ? position : null;
        return {
          status: "opened",
          reading: pdfReading({
            book,
            file,
            chapters,
            position: at && { kind: "pdf", page: at.page, offset: at.offset },
          }),
        };
      }
      // Its file and its text are stored together, so they are of one kind.
      if (book.kind === "pdf" || text.kind === "pdf") {
        return { status: "failed", reason: "not-found" };
      }
      return {
        status: "opened",
        reading: epubReading({
          book,
          file,
          chapters: text.chapters,
          positions: text.positions,
          position: position && position.kind !== "pdf" ? position.cfi : null,
        }),
      };
    },
    async recordPosition({ bookId, cause, ...at }) {
      const location = locationOf(at);
      const recorded = await write(() =>
        db.transaction("rw", db.books, db.bookTexts, db.readingPositions, db.outbox, async () => {
          const [record, text, saved] = await Promise.all([
            db.books.get(bookId),
            db.bookTexts.get(bookId),
            db.readingPositions.get(bookId),
          ]);
          if (!record || !isHere(record) || !text) return false;
          const place = placeIn({ record, text, location });
          if (!place) return false;
          // Laying out again shows the Screen holding the saved position, which
          // may start earlier; keeping the saved position stops it drifting back.
          if (cause === "layout" && saved) return false;
          const now = Date.now();
          await savePosition({ bookId, location, place, at: now });
          const status = statusAfter({ status: record.status, cause });
          if (status !== record.status) {
            await changeStatus({ bookId, status, finishedAt: null, at: now });
          }
          return true;
        }),
      );
      if (recorded) sync.changed("soon");
    },
    async bookmarks(bookId) {
      await writes;
      const records = await db.bookmarks.where("bookId").equals(bookId).toArray();
      const kept = records.filter((record) => !isDeleted(record) && storedKind(record) !== null);
      return inBookOrder(
        kept.map(({ deletedAt: _deletedAt, origin: _origin, ...bookmark }) => ({
          ...bookmark,
          ...locationOf(bookmark),
        })),
      );
    },
    async addBookmark({ bookId, text, ...at }) {
      const location = locationOf(at);
      const added = await write(() =>
        db.transaction("rw", db.books, db.bookTexts, db.bookmarks, db.outbox, async () => {
          const [record, stored] = await Promise.all([
            db.books.get(bookId),
            db.bookTexts.get(bookId),
          ]);
          if (!record || !isHere(record) || !stored) return null;
          const place = placeIn({ record, text: stored, location });
          if (!place) return null;
          const bookmark: Bookmark = {
            id: crypto.randomUUID(),
            bookId,
            page: place.page,
            snippet: snippetOf(text),
            createdAt: Date.now(),
            ...location,
          };
          await db.bookmarks.add({ ...bookmark, deletedAt: null, origin: "made-here" });
          await db.outbox.add({
            entity: "bookmark",
            id: bookmark.id,
            kind: "put",
            at: bookmark.createdAt,
          });
          return bookmark;
        }),
      );
      if (added) sync.changed("now");
      return added;
    },
    async removeBookmark(bookmarkId) {
      const removed = await write(() =>
        db.transaction("rw", db.bookmarks, db.outbox, async () => {
          const record = await db.bookmarks.get(bookmarkId);
          if (!record || isDeleted(record)) return false;
          const now = Date.now();
          await db.bookmarks.update(bookmarkId, { deletedAt: now });
          if (isChangeSent(record)) {
            await db.outbox.add({ entity: "bookmark", id: bookmarkId, kind: "delete", at: now });
          }
          return true;
        }),
      );
      if (removed) sync.changed("now");
    },
    async highlights(bookId) {
      await writes;
      const rows = await db.highlights.where("bookId").equals(bookId).toArray();
      return inDrawingOrder(liveHighlights(rows));
    },
    highlightsByBook: highlightGroups,
    async exportNotes({ scope, date }) {
      return notesExport({ groups: await highlightGroups(), scope, date });
    },
    async addHighlight({ bookId, colour, text, ...range }) {
      const added = await write(() =>
        db.transaction("rw", db.books, db.bookTexts, db.highlights, db.outbox, async () => {
          const [record, stored] = await Promise.all([
            db.books.get(bookId),
            db.bookTexts.get(bookId),
          ]);
          if (!record || !isHere(record) || record.kind !== range.kind) return null;
          const id = crypto.randomUUID();
          // randomUUID always makes one; the check gives it its type.
          if (!isHighlightId(id)) return null;
          const now = stamp();
          const highlight: Highlight = {
            id,
            bookId,
            ...range,
            colour,
            text,
            note: null,
            createdAt: now,
            updatedAt: now,
          };
          const place = placeHighlight({ range, text: stored });
          await db.highlights.add({
            ...highlight,
            deletedAt: null,
            fieldChanges: { colour: changedHere(now), note: changedHere(now) },
            origin: "made-here",
            ...(place ? { place } : {}),
          });
          await db.outbox.add({ entity: "highlight", id, kind: "put", at: now });
          return highlight;
        }),
      );
      if (added) sync.changed("now");
      return added;
    },
    recolourHighlight({ highlightId, colour }) {
      return changeHighlight({ highlightId, change: { kind: "colour", colour } });
    },
    deleteHighlight(highlightId) {
      // The Note lives on the Highlight's row, so it goes with it.
      return changeHighlight({ highlightId, change: { kind: "delete" } });
    },
    setNote({ highlightId, note }) {
      return changeHighlight({ highlightId, change: { kind: "note", note: noteOf(note) } });
    },
    clearNote(highlightId) {
      return changeHighlight({ highlightId, change: { kind: "note", note: null } });
    },
    async markFinished(bookId) {
      const changed = await write(() =>
        db.transaction("rw", db.books, db.outbox, async () => {
          const record = await db.books.get(bookId);
          if (!record || !isListed(record) || record.status === "FINISHED") return false;
          const now = Date.now();
          await changeStatus({ bookId, status: "FINISHED", finishedAt: now, at: now });
          return true;
        }),
      );
      if (changed) sync.changed("now");
    },
    async setFavorite({ bookId, favorite }) {
      const changed = await write(() =>
        db.transaction("rw", db.books, db.outbox, async () => {
          const record = await db.books.get(bookId);
          if (!record || !isListed(record) || record.favorite === favorite) return false;
          const now = Date.now();
          await db.books.update(bookId, {
            favorite,
            updatedAt: now,
            "fieldChanges.favorite": { at: now, madeOn: { kind: "this-device" } },
          });
          await db.outbox.add({ entity: "book", id: bookId, kind: "favorite", at: now });
          return true;
        }),
      );
      if (changed) sync.changed("now");
    },
    async readingSettings() {
      await writes;
      const [device, shared] = await Promise.all([
        db.settings.get("reading"),
        db.settings.get("sharedReading"),
      ]);
      return readingSettingsOf({
        device: parseDeviceReadingSettings(device?.value),
        shared: parseSharedReadingSettings(shared?.value),
      });
    },
    async saveReadingSettings(change) {
      const changed = await write(() =>
        db.transaction("rw", db.settings, db.outbox, async () => {
          const [device, stored] = await Promise.all([
            db.settings.get("reading"),
            db.settings.get("sharedReading"),
          ]);
          const shared = parseSharedReadingSettings(stored?.value);
          const settings: ReadingSettings = {
            ...readingSettingsOf({ device: parseDeviceReadingSettings(device?.value), shared }),
            ...change,
          };
          const at = Date.now();
          const madeHere = changedHere(at);
          // Only those given: a stored page-turn style shown as Fade isn't a change to Fade.
          const changes = SHARED_READING_SETTINGS.filter(
            (setting) => change[setting] !== undefined && change[setting] !== shared[setting].value,
          );
          await db.settings.bulkPut([
            { key: "reading", value: parseDeviceReadingSettings(settings) },
            {
              key: "sharedReading",
              value: {
                theme: changes.includes("theme")
                  ? { value: settings.theme, change: madeHere }
                  : shared.theme,
                typeface: changes.includes("typeface")
                  ? { value: settings.typeface, change: madeHere }
                  : shared.typeface,
                pageTurn: changes.includes("pageTurn")
                  ? { value: settings.pageTurn, change: madeHere }
                  : shared.pageTurn,
              } satisfies typeof shared,
            },
          ]);
          await db.outbox.bulkAdd(
            changes.map((id): PendingChange => ({ entity: "readingSetting", id, kind: "put", at })),
          );
          return changes.length > 0;
        }),
      );
      if (changed) sync.changed("now");
    },
    async needsWelcome() {
      await writes;
      const [welcomed, books] = await Promise.all([
        db.settings.get("welcomed"),
        db.books.filter((book) => isHere(book)).count(),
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
      if (!record || !isHere(record) || !record.coverType) return null;
      return fileStore.read(coverFileKey(record.contentHash), record.coverType);
    },
    async pendingChanges() {
      await writes;
      const records = await db.outbox.orderBy("seq").toArray();
      return records.map(({ seq: _seq, ...change }) => change);
    },
    syncNow: () => sync.syncNow(),
    onSyncedChanges: (listener) => sync.onSyncedChanges(listener),
    syncStatus: () => sync.syncStatus(),
    onSyncStatusChange: (listener) => sync.onSyncStatusChange(listener),
    setSyncSwitch: (on) => sync.setSyncSwitch(on),
    close() {
      sync.stop();
      db.close();
    },
    async destroy() {
      sync.stop();
      await db.delete();
      await FileStore.remove(name);
    },
  };
}

/** Where a chapter (by its number in the contents, from 1) starts, or null when there is none. */
function chapterStart({
  text,
  chapter,
}: {
  text: BookTextRecord;
  chapter: number;
}): BookLocation | null {
  if (text.kind === "pdf") {
    const page = text.chapters[chapter - 1]?.page;
    return page === undefined ? null : { kind: "pdf", page, offset: 0 };
  }
  const cfi = text.chapters[chapter - 1]?.start;
  return cfi === undefined ? null : { kind: "epub", cfi };
}

/** Where a location is in a Book, or null when it isn't of the Book's kind. */
function placeIn({
  record,
  text,
  location,
}: {
  record: BookRecord;
  text: BookTextRecord;
  location: BookLocation;
}): ScreenPlace | null {
  if (text.kind === "pdf") {
    const { chapters } = text;
    const { pageCount } = record;
    return location.kind === "pdf"
      ? placeOnPage({ chapters, pageCount, page: location.page })
      : null;
  }
  return location.kind === "epub" ? placeOf({ ...text, cfi: location.cfi }) : null;
}

/** Listed Books, the one added first first. */
function inAddedOrder(listed: readonly { record: BookRecord; book: Book }[]): Book[] {
  return [...listed].sort((a, b) => a.record.addedAt - b.record.addedAt).map(({ book }) => book);
}

/** A Highlight read from a stored row, with the place kept on the row, if it keeps one. */
interface StoredHighlight {
  highlight: Highlight;
  keptPlace: HighlightPlace | undefined;
}

/** The Highlights among stored rows that are whole and not deleted, with their kept places. */
function readHighlights(rows: readonly unknown[]): StoredHighlight[] {
  return rows.flatMap((row) => {
    const highlight = isDeleted(row) ? null : parseHighlight(row);
    return highlight ? [{ highlight, keptPlace: parseStoredPlace(row) }] : [];
  });
}

/** The Highlights among stored rows that are whole and not deleted. */
function liveHighlights(rows: readonly unknown[]): Highlight[] {
  return readHighlights(rows).map(({ highlight }) => highlight);
}

/**
 * Highlights with their places: the one kept when each was made, else worked
 * out from the Book's text, else none.
 */
function placeHighlights({
  live,
  text,
}: {
  live: readonly StoredHighlight[];
  text: BookTextRecord | undefined;
}): PlacedHighlight[] {
  return live.map(({ highlight, keptPlace }) => ({
    ...highlight,
    place: keptPlace ?? placeHighlight({ range: highlight, text }),
  }));
}

function placeHighlight({
  range,
  text,
}: {
  range: TextRange;
  text: BookTextRecord | undefined;
}): HighlightPlace | null {
  if (range.kind === "epub") {
    const epubText = epubTextOf(text);
    return epubText ? highlightPlace({ ...epubText, cfi: range.cfi }) : null;
  }
  if (text?.kind !== "pdf") return null;
  const { page } = range.start;
  // A chapter's number doesn't depend on the Book's length, which isn't at hand.
  const { chapter } = placeOnPage({ chapters: text.chapters, page, pageCount: page });
  return { page, chapter: chapter?.number ?? null };
}

/** One change to a Highlight that isn't deleted: the kinds a Highlight's PendingChange names, besides `put`. */
type HighlightChange =
  | { kind: "colour"; colour: HighlightColour }
  | { kind: "note"; note: string | null }
  | { kind: "delete" };

// Every kind of HighlightChange is a kind of PendingChange for a Highlight.
type _HighlightChangeIsPending = HighlightChange["kind"] extends Extract<
  PendingChange,
  { entity: "highlight" }
>["kind"]
  ? true
  : never;
const _highlightChangeIsPending: _HighlightChangeIsPending = true;

/** What a change writes on a Highlight's row besides `updatedAt`, its field's time included. */
function updateFor({ change, at }: { change: HighlightChange; at: number }) {
  switch (change.kind) {
    case "colour":
      return { colour: change.colour, "fieldChanges.colour": changedHere(at) };
    case "note":
      return { note: change.note, "fieldChanges.note": changedHere(at) };
    case "delete":
      return { deletedAt: at };
    default: {
      const _exhaustive: never = change;
      return _exhaustive;
    }
  }
}

/** A change made on this Device at `at`. */
function changedHere(at: number): FieldChange {
  return { at, madeOn: { kind: "this-device" } };
}

function toBook({
  record,
  position: stored,
}: {
  record: BookRecord;
  position: ReadingPositionRecord | undefined;
}): Book {
  const position = readablePosition(stored);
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
    finishedAt,
    favorite,
    addedAt,
  } = record;
  return {
    id,
    contentHash,
    kind: isSupportedKind(record.kind) ? record.kind : "unsupported",
    title,
    author,
    language,
    chapterCount,
    pageCount,
    cover,
    status,
    finishedAt: status === "FINISHED" ? finishedAt : null,
    favorite,
    addedAt,
    progress: position
      ? { chapter: position.chapter, page: position.page, fraction: position.fraction }
      : null,
    lastRead: position ? lastReadOf(position) : null,
  };
}

/** When and where a Reading position was recorded. */
function lastReadOf(position: ReadingPositionRecord): LastRead {
  const { recordedOn } = position;
  switch (recordedOn.kind) {
    case "this-device":
      return { at: position.updatedAt, on: { kind: "this-device" } };
    case "other-device":
      return {
        at: position.updatedAt,
        on: { kind: "other-device", deviceKind: recordedOn.deviceKind },
      };
    default: {
      const _exhaustive: never = recordedOn;
      return _exhaustive;
    }
  }
}

/**
 * When a Book was last opened here or read on another Device, whichever is
 * later; null when neither has happened.
 */
function lastReadAt({
  record,
  lastRead,
}: {
  record: BookRecord;
  lastRead: LastRead | null;
}): number | null {
  const elsewhere = lastRead?.on.kind === "other-device" ? lastRead.at : null;
  if (record.lastOpenedAt === null) return elsewhere;
  return elsewhere === null ? record.lastOpenedAt : Math.max(record.lastOpenedAt, elsewhere);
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
  return filename.replace(/\.(epub|pdf)$/i, "").trim() || filename;
}

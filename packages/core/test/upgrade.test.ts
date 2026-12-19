import { Dexie } from "dexie";
import { describe, expect, it } from "vitest";
import { DEFAULT_READING_SETTINGS, isHighlightId } from "../src/index";
import { freshLibrary } from "./library-helper";

const BOOK_ID = "old-book";
const HIGHLIGHT_ID = "5f0c3a52-2a3e-4c43-9d6b-6f4b8f1d2e11";
const BOOKMARK_ID = "old-bookmark";
const REMOVED_ID = "removed-book";
const REMOVED_HIGHLIGHT_ID = "8c1d2e3f-4a5b-4c6d-8e7f-9a0b1c2d3e4f";
const TIME = Date.UTC(2026, 10, 20);

/** Two chapters over three Pages: "One" on Pages 1–2, "Two" on Page 3. */
const TEXT = {
  chapters: [
    { title: "One", depth: 0, page: 1, start: "epubcfi(/6/2!/4/2/1:0)" },
    { title: "Two", depth: 0, page: 3, start: "epubcfi(/6/4!/4/2/1:0)" },
  ],
  positions: ["epubcfi(/6/2!/4/2/1:0)", "epubcfi(/6/2!/4/2/1:1024)", "epubcfi(/6/4!/4/2/1:0)"],
};

/**
 * A library as version 6 stored it: one Book with a Reading position, a
 * Highlight (and Note) and a Bookmark, and a Removed Book with a Highlight.
 */
async function versionSixLibrary(name: string): Promise<void> {
  const old = new Dexie(name);
  old.version(6).stores({
    books: "id, &contentHash, updatedAt",
    bookTexts: "bookId",
    readingPositions: "bookId",
    settings: "key",
    bookmarks: "id, bookId",
    highlights: "id, bookId",
  });
  await old.table("books").add({
    id: BOOK_ID,
    contentHash: "hash-of-old-book",
    title: "Old Book",
    author: "Ann Author",
    language: "en",
    chapterCount: 2,
    pageCount: 3,
    cover: { kind: "generated", background: "forest", foreground: "cream" },
    coverType: null,
    status: "READING",
    favorite: true,
    addedAt: TIME,
    lastOpenedAt: TIME,
    finishedAt: null,
    updatedAt: TIME,
    removedAt: null,
  });
  await old.table("books").add({
    id: REMOVED_ID,
    contentHash: "hash-of-removed-book",
    title: "Removed Book",
    author: null,
    language: "en",
    chapterCount: 2,
    pageCount: 3,
    cover: { kind: "generated", background: "sage", foreground: "ink" },
    coverType: null,
    status: "NEW",
    favorite: false,
    addedAt: TIME,
    lastOpenedAt: null,
    finishedAt: null,
    updatedAt: TIME,
    removedAt: TIME,
  });
  await old
    .table("bookTexts")
    .bulkAdd([BOOK_ID, REMOVED_ID].map((bookId) => ({ bookId, ...TEXT })));
  await old.table("readingPositions").add({
    bookId: BOOK_ID,
    cfi: "epubcfi(/6/2!/4/2/1:1024)",
    chapter: 1,
    page: 2,
    fraction: 0.5,
    updatedAt: TIME,
  });
  await old.table("highlights").add({
    id: HIGHLIGHT_ID,
    bookId: BOOK_ID,
    cfi: "epubcfi(/6/2!/4/2,/1:1100,/1:1150)",
    colour: "GREEN",
    text: "a kept passage",
    note: "Still true",
    createdAt: TIME,
    updatedAt: TIME,
  });
  await old.table("highlights").add({
    id: REMOVED_HIGHLIGHT_ID,
    bookId: REMOVED_ID,
    cfi: "epubcfi(/6/4!/4/2,/1:5,/1:25)",
    colour: "PINK",
    text: "from a removed book",
    note: null,
    createdAt: TIME + 1,
    updatedAt: TIME + 1,
  });
  await old.table("bookmarks").add({
    id: BOOKMARK_ID,
    bookId: BOOK_ID,
    cfi: "epubcfi(/6/2!/4/2/1:0)",
    page: 1,
    snippet: "Opening words",
    createdAt: TIME,
  });
  old.close();
}

describe("opening a library stored by an earlier version", () => {
  it("keeps its Books, Reading positions, Highlights, Notes and Bookmarks", async () => {
    const name = `test-${crypto.randomUUID()}`;
    await versionSixLibrary(name);

    const library = await freshLibrary(name);

    expect(await library.books()).toMatchObject([
      {
        id: BOOK_ID,
        kind: "epub",
        title: "Old Book",
        status: "READING",
        favorite: true,
        progress: { chapter: 1, page: 2, fraction: 0.5 },
      },
    ]);
    expect(await library.highlights(BOOK_ID)).toMatchObject([
      { id: HIGHLIGHT_ID, colour: "GREEN", text: "a kept passage", note: "Still true" },
    ]);
    expect(await library.bookmarks(BOOK_ID)).toMatchObject([{ id: BOOKMARK_ID, page: 1 }]);
    expect(await library.pendingChanges()).toEqual([]);
  });

  it("keeps each Highlight's place, so it stays placed without the Book's text", async () => {
    const name = `test-${crypto.randomUUID()}`;
    await versionSixLibrary(name);
    const library = await freshLibrary(name);
    await library.books();
    const db = new Dexie(name);
    await db.open();
    await db.table("bookTexts").bulkDelete([BOOK_ID, REMOVED_ID]);
    db.close();

    const groups = await library.highlightsByBook();

    expect(
      groups.map(({ book, removed, highlights }) => ({
        book: book.id,
        removed,
        places: highlights.map(({ place }) => place),
      })),
    ).toEqual([
      { book: REMOVED_ID, removed: true, places: [{ page: 3, chapter: 2 }] },
      { book: BOOK_ID, removed: false, places: [{ page: 2, chapter: 1 }] },
    ]);
  });

  it("lets its records change as before, each change waiting to sync", async () => {
    const name = `test-${crypto.randomUUID()}`;
    await versionSixLibrary(name);
    const library = await freshLibrary(name);

    await library.setFavorite({ bookId: BOOK_ID, favorite: false });
    await library.markFinished(BOOK_ID);
    await library.recolourHighlight({ highlightId: highlightId(), colour: "PINK" });
    await library.removeBookmark(BOOKMARK_ID);

    expect((await library.pendingChanges()).map(({ entity, kind }) => `${entity} ${kind}`)).toEqual(
      ["book favorite", "book status", "highlight colour", "bookmark delete"],
    );
    expect(await library.books()).toMatchObject([{ favorite: false, status: "FINISHED" }]);
    expect(await library.highlights(BOOK_ID)).toMatchObject([{ colour: "PINK" }]);
    expect(await library.bookmarks(BOOK_ID)).toEqual([]);
  });
});

/**
 * A library as version 8 stored it: one Book Finished here, read last on
 * another Device of the Account.
 */
async function versionEightLibrary(name: string): Promise<void> {
  const old = new Dexie(name);
  old.version(8).stores({
    books: "id, &contentHash, updatedAt",
    bookTexts: "bookId",
    readingPositions: "bookId",
    settings: "key",
    bookmarks: "id, bookId",
    highlights: "id, bookId",
    outbox: "++seq",
  });
  await old.table("books").add({
    id: BOOK_ID,
    contentHash: "hash-of-old-book",
    title: "Old Book",
    author: "Ann Author",
    language: "en",
    chapterCount: 2,
    pageCount: 3,
    cover: { kind: "generated", background: "forest", foreground: "cream" },
    coverType: null,
    status: "FINISHED",
    favorite: true,
    addedAt: TIME,
    lastOpenedAt: TIME,
    finishedAt: TIME + 1,
    updatedAt: TIME + 1,
    fieldTimes: { favorite: TIME, status: TIME + 1 },
    presence: { kind: "here" },
  });
  await old.table("bookTexts").add({ bookId: BOOK_ID, ...TEXT });
  await old.table("readingPositions").add({
    bookId: BOOK_ID,
    cfi: "epubcfi(/6/4!/4/2/1:0)",
    chapter: 2,
    page: 3,
    fraction: 1,
    updatedAt: TIME + 2,
    recordedOn: { kind: "other-device", deviceId: "0b5c9b0e-6f7e-4f53-9d3a-1c2b3d4e5f60" },
  });
  old.close();
}

describe("opening a library stored by version 8", () => {
  it("keeps its Books' Favorite, status and finished time, and where they were last read", async () => {
    const name = `test-${crypto.randomUUID()}`;
    await versionEightLibrary(name);

    const library = await freshLibrary(name);

    expect(await library.recent()).toMatchObject([
      {
        id: BOOK_ID,
        favorite: true,
        status: "FINISHED",
        finishedAt: TIME + 1,
        // Which kind of Device read it wasn't kept then.
        lastRead: { at: TIME + 2, on: { kind: "other-device", deviceKind: null } },
      },
    ]);
  });
});

/** Reading settings changed from every default, as one record held them before some synced. */
const OLD_READING_SETTINGS = {
  textSize: 22,
  typeface: "atkinson",
  theme: "night",
  lineSpacing: "airy",
  margins: "wide",
  pageTurn: "none",
} as const;

/** A library as version 11 stored it: only its Reading settings, all in one record. */
async function versionElevenLibrary(name: string): Promise<void> {
  const old = new Dexie(name);
  old.version(11).stores({
    books: "id, &contentHash, updatedAt",
    bookTexts: "bookId",
    readingPositions: "bookId",
    settings: "key",
    bookmarks: "id, bookId",
    highlights: "id, bookId",
    outbox: "++seq",
  });
  await old.table("settings").put({ key: "reading", value: OLD_READING_SETTINGS });
  old.close();
}

describe("opening a library stored by version 11", () => {
  it("keeps every Reading setting as it was, the shared ones not waiting to sync", async () => {
    const name = `test-${crypto.randomUUID()}`;
    await versionElevenLibrary(name);

    const library = await freshLibrary(name);

    expect(await library.readingSettings()).toEqual(OLD_READING_SETTINGS);
    expect(await library.pendingChanges()).toEqual([]);
  });

  it("keeps the defaults on a Device that never changed its Reading settings", async () => {
    const name = `test-${crypto.randomUUID()}`;
    const old = new Dexie(name);
    old.version(11).stores({ settings: "key" });
    await old.open();
    old.close();

    const library = await freshLibrary(name);

    expect(await library.readingSettings()).toEqual(DEFAULT_READING_SETTINGS);
  });
});

function highlightId() {
  const [id] = [HIGHLIGHT_ID].filter(isHighlightId);
  if (!id) throw new Error("Not a Highlight id");
  return id;
}

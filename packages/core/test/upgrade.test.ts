import { Dexie } from "dexie";
import { describe, expect, it } from "vitest";
import { isHighlightId } from "../src/index";
import { freshLibrary } from "./library-helper";

const BOOK_ID = "old-book";
const HIGHLIGHT_ID = "5f0c3a52-2a3e-4c43-9d6b-6f4b8f1d2e11";
const BOOKMARK_ID = "old-bookmark";
const TIME = Date.UTC(2026, 10, 20);

/** A library as version 6 stored it: one Book with a Highlight (and Note) and a Bookmark. */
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
  await old.table("bookTexts").add({
    bookId: BOOK_ID,
    chapters: [
      { title: "One", depth: 0, page: 1, start: "epubcfi(/6/2!/4/2/1:0)" },
      { title: "Two", depth: 0, page: 3, start: "epubcfi(/6/4!/4/2/1:0)" },
    ],
    positions: ["epubcfi(/6/2!/4/2/1:0)", "epubcfi(/6/2!/4/2/1:1024)", "epubcfi(/6/4!/4/2/1:0)"],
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
  it("keeps its Books, Highlights, Notes and Bookmarks", async () => {
    const name = `test-${crypto.randomUUID()}`;
    await versionSixLibrary(name);

    const library = await freshLibrary(name);

    expect(await library.books()).toMatchObject([
      { id: BOOK_ID, title: "Old Book", status: "READING", favorite: true },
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
    await db.table("bookTexts").delete(BOOK_ID);
    db.close();

    const [group] = await library.highlightsByBook();

    expect(group?.highlights.map(({ place }) => place)).toEqual([{ page: 2, chapter: 1 }]);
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

function highlightId() {
  const [id] = [HIGHLIGHT_ID].filter(isHighlightId);
  if (!id) throw new Error("Not a Highlight id");
  return id;
}

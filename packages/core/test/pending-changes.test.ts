import { isRangeCfi } from "@margin/epub";
import { describe, expect, it } from "vitest";
import type { PendingChange } from "../src/index";
import { buildEpub, cfiAt, text } from "./epub-builder";
import { freshLibrary, importOne } from "./library-helper";

const ONE_CHAPTER = {
  title: "One Chapter",
  chapters: [{ title: "One", body: `<p>${text(3 * 1024)}</p>` }],
};

const TWO_CHAPTERS = {
  title: "Two Chapters",
  chapters: [
    { title: "One", body: `<p>${text(3 * 1024)}</p>` },
    { title: "Two", body: `<p>${text(2 * 1024)}</p>` },
  ],
};

const PASSAGE = (() => {
  const cfi = "epubcfi(/6/2!/4/2,/1:10,/1:60)";
  if (!isRangeCfi(cfi)) throw new Error(`Not a range CFI: ${cfi}`);
  return cfi;
})();

describe("changes waiting to sync", () => {
  it("are none in a new library", async () => {
    const library = await freshLibrary();

    expect(await library.pendingChanges()).toEqual([]);
  });

  it("include a Book once it is imported", async () => {
    const library = await freshLibrary();

    const book = await importOne(library, buildEpub(ONE_CHAPTER));

    expect(await library.pendingChanges()).toEqual([
      { entity: "book", id: book.id, kind: "put", at: book.addedAt },
    ]);
  });

  it("name the field when a Book is made a favorite or its status changes", async () => {
    const library = await freshLibrary();
    const book = await importOne(library, buildEpub(ONE_CHAPTER));

    await library.setFavorite({ bookId: book.id, favorite: true });
    await library.markFinished(book.id);

    expect(kindsSince(await library.pendingChanges(), 1)).toEqual([
      { entity: "book", id: book.id, kind: "favorite" },
      { entity: "book", id: book.id, kind: "status" },
    ]);
  });

  it("are not recorded for a write that changes nothing", async () => {
    const library = await freshLibrary();
    const book = await importOne(library, buildEpub(ONE_CHAPTER));
    await library.setFavorite({ bookId: book.id, favorite: true });
    await library.markFinished(book.id);
    const before = await library.pendingChanges();

    await library.setFavorite({ bookId: book.id, favorite: true });
    await library.markFinished(book.id);
    await library.setFavorite({ bookId: "not-a-book", favorite: true });

    expect(await library.pendingChanges()).toEqual(before);
  });

  it("include the Reading position whenever it is saved or a chapter is opened", async () => {
    const library = await freshLibrary();
    const book = await importOne(library, buildEpub(TWO_CHAPTERS));

    await library.recordPosition({
      bookId: book.id,
      kind: "epub",
      cfi: cfiAt({ spine: 0, offset: 1200 }),
      cause: "page-turn",
    });
    await library.open(book.id, { kind: "chapter", chapter: 2 });

    expect(kindsSince(await library.pendingChanges(), 1)).toEqual([
      { entity: "readingPosition", id: book.id, kind: "put" },
      { entity: "book", id: book.id, kind: "status" },
      { entity: "readingPosition", id: book.id, kind: "put" },
    ]);
  });

  it("include a Bookmark when it is added and when it is deleted", async () => {
    const library = await freshLibrary();
    const book = await importOne(library, buildEpub(TWO_CHAPTERS));
    const bookmark = await library.addBookmark({
      bookId: book.id,
      kind: "epub",
      cfi: cfiAt({ spine: 0, offset: 0 }),
      text: "Opening words",
    });
    if (!bookmark) throw new Error("Bookmark not made");

    await library.removeBookmark(bookmark.id);

    expect(kindsSince(await library.pendingChanges(), 1)).toEqual([
      { entity: "bookmark", id: bookmark.id, kind: "put" },
      { entity: "bookmark", id: bookmark.id, kind: "delete" },
    ]);
    expect(await library.bookmarks(book.id)).toEqual([]);
  });

  it("don't include deleting a Bookmark that isn't there", async () => {
    const library = await freshLibrary();

    await library.removeBookmark("not-a-bookmark");

    expect(await library.pendingChanges()).toEqual([]);
  });

  it("name what changed about a Highlight, and include its deletion", async () => {
    const library = await freshLibrary();
    const book = await importOne(library, buildEpub(TWO_CHAPTERS));
    const highlight = await library.addHighlight({
      bookId: book.id,
      kind: "epub",
      cfi: PASSAGE,
      colour: "YELLOW",
      text: "a passage",
    });
    if (!highlight) throw new Error("Highlight not made");

    await library.recolourHighlight({ highlightId: highlight.id, colour: "PINK" });
    await library.setNote({ highlightId: highlight.id, note: "Worth rereading" });
    await library.clearNote(highlight.id);
    await library.deleteHighlight(highlight.id);

    expect(kindsSince(await library.pendingChanges(), 1)).toEqual([
      { entity: "highlight", id: highlight.id, kind: "put" },
      { entity: "highlight", id: highlight.id, kind: "colour" },
      { entity: "highlight", id: highlight.id, kind: "note" },
      { entity: "highlight", id: highlight.id, kind: "note" },
      { entity: "highlight", id: highlight.id, kind: "delete" },
    ]);
  });

  it("don't include changes to a deleted Highlight", async () => {
    const library = await freshLibrary();
    const book = await importOne(library, buildEpub(TWO_CHAPTERS));
    const highlight = await library.addHighlight({
      bookId: book.id,
      kind: "epub",
      cfi: PASSAGE,
      colour: "YELLOW",
      text: "a passage",
    });
    if (!highlight) throw new Error("Highlight not made");
    await library.deleteHighlight(highlight.id);
    const before = await library.pendingChanges();

    await library.recolourHighlight({ highlightId: highlight.id, colour: "PINK" });
    await library.setNote({ highlightId: highlight.id, note: "Too late" });
    await library.deleteHighlight(highlight.id);

    expect(await library.pendingChanges()).toEqual(before);
  });
});

/** The changes after the first `skip`, without their times. */
function kindsSince(changes: readonly PendingChange[], skip: number) {
  return changes.slice(skip).map(({ at: _at, ...change }) => change);
}

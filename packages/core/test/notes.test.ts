import { isRangeCfi, type RangeCfi } from "@margin/epub";
import { Dexie } from "dexie";
import { describe, expect, it } from "vitest";
import type { Highlight, Library, NewHighlight } from "../src/index";
import { buildEpub, text } from "./epub-builder";
import { freshLibrary, importOne } from "./library-helper";

/** Three Pages in chapter One (Pages 1 to 3), two in chapter Two (Pages 4 and 5). */
const TWO_CHAPTERS = {
  chapters: [
    { title: "One", body: `<p>${text(3 * 1024)}</p>` },
    { title: "Two", body: `<p>${text(2 * 1024)}</p>` },
  ],
};

/** Range CFI of characters `start` to `end` in the one paragraph of spine item `spine` (0-based). */
function rangeAt({ spine, start, end }: { spine: number; start: number; end: number }): RangeCfi {
  const cfi = `epubcfi(/6/${2 * spine + 2}!/4/2,/1:${start},/1:${end})`;
  if (!isRangeCfi(cfi)) throw new Error(`Not a range CFI: ${cfi}`);
  return cfi;
}

/** Page 1, chapter 1. */
const OPENING = rangeAt({ spine: 0, start: 10, end: 60 });
/** Page 2, chapter 1. */
const PAGE_TWO = rangeAt({ spine: 0, start: 1100, end: 1150 });
/** Page 4, chapter 2. */
const CHAPTER_TWO = rangeAt({ spine: 1, start: 5, end: 25 });

async function bookIn(library: Library, book: { title: string; author?: string }) {
  return importOne(library, buildEpub({ ...TWO_CHAPTERS, ...book }));
}

async function addOne(library: Library, highlight: NewHighlight): Promise<Highlight> {
  const added = await library.addHighlight(highlight);
  if (!added) throw new Error("Highlight not made");
  return added;
}

describe("Highlights by Book", () => {
  it("are none in a library without Highlights", async () => {
    const library = await freshLibrary();
    await bookIn(library, { title: "Unmarked" });

    expect(await library.highlightsByBook()).toEqual([]);
  });

  it("group every Highlight under its Book, with the Book's title and author", async () => {
    const library = await freshLibrary();
    const book = await bookIn(library, { title: "Marked", author: "Ann Author" });
    const highlight = await addOne(library, {
      bookId: book.id,
      kind: "epub",
      cfi: OPENING,
      colour: "GREEN",
      text: "kept",
    });
    await library.setNote({ highlightId: highlight.id, note: "A thought." });

    const [noted] = await library.highlights(book.id);

    expect(noted?.note).toBe("A thought.");
    expect(await library.highlightsByBook()).toEqual([
      {
        book: { id: book.id, title: "Marked", author: "Ann Author" },
        removed: false,
        highlights: [{ ...noted, place: { page: 1, chapter: 1 } }],
      },
    ]);
  });

  it("place each Highlight on its Page and in its chapter", async () => {
    const library = await freshLibrary();
    const book = await bookIn(library, { title: "Placed" });
    await addOne(library, {
      bookId: book.id,
      kind: "epub",
      cfi: OPENING,
      colour: "YELLOW",
      text: "a",
    });
    await addOne(library, {
      bookId: book.id,
      kind: "epub",
      cfi: PAGE_TWO,
      colour: "YELLOW",
      text: "b",
    });
    await addOne(library, {
      bookId: book.id,
      kind: "epub",
      cfi: CHAPTER_TWO,
      colour: "YELLOW",
      text: "c",
    });

    const [group] = await library.highlightsByBook();

    expect(group?.highlights.map(({ text, place }) => ({ text, place }))).toEqual([
      { text: "a", place: { page: 1, chapter: 1 } },
      { text: "b", place: { page: 2, chapter: 1 } },
      { text: "c", place: { page: 4, chapter: 2 } },
    ]);
  });

  it("keep each Highlight's Page and chapter when the Book's text isn't on this Device", async () => {
    const name = `test-${crypto.randomUUID()}`;
    const library = await freshLibrary(name);
    const book = await bookIn(library, { title: "Elsewhere" });
    await addOne(library, {
      bookId: book.id,
      kind: "epub",
      cfi: PAGE_TWO,
      colour: "YELLOW",
      text: "b",
    });
    await addOne(library, {
      bookId: book.id,
      kind: "epub",
      cfi: CHAPTER_TWO,
      colour: "YELLOW",
      text: "c",
    });
    // As for a Book known only from another Device: its record, no text.
    const db = new Dexie(name);
    await db.open();
    await db.table("bookTexts").delete(book.id);
    db.close();

    const [group] = await library.highlightsByBook();

    expect(group?.highlights.map(({ text, place }) => ({ text, place }))).toEqual([
      { text: "b", place: { page: 2, chapter: 1 } },
      { text: "c", place: { page: 4, chapter: 2 } },
    ]);
  });

  it("list a Book's Highlights in the order of its text, whenever they were made", async () => {
    const library = await freshLibrary();
    const book = await bookIn(library, { title: "Text order" });
    await addOne(library, {
      bookId: book.id,
      kind: "epub",
      cfi: CHAPTER_TWO,
      colour: "PINK",
      text: "last",
    });
    await addOne(library, {
      bookId: book.id,
      kind: "epub",
      cfi: OPENING,
      colour: "GREEN",
      text: "first",
    });
    await addOne(library, {
      bookId: book.id,
      kind: "epub",
      cfi: PAGE_TWO,
      colour: "YELLOW",
      text: "middle",
    });

    const [group] = await library.highlightsByBook();

    expect(group?.highlights.map(({ text }) => text)).toEqual(["first", "middle", "last"]);
  });

  it("order Books by their most recent Highlight", async () => {
    const library = await freshLibrary();
    const older = await bookIn(library, { title: "Older" });
    const newer = await bookIn(library, { title: "Newer" });
    const quiet = await bookIn(library, { title: "Quiet" });
    await addOne(library, {
      bookId: quiet.id,
      kind: "epub",
      cfi: OPENING,
      colour: "YELLOW",
      text: "q",
    });
    await addOne(library, {
      bookId: older.id,
      kind: "epub",
      cfi: OPENING,
      colour: "YELLOW",
      text: "o1",
    });
    await addOne(library, {
      bookId: newer.id,
      kind: "epub",
      cfi: OPENING,
      colour: "YELLOW",
      text: "n",
    });
    await addOne(library, {
      bookId: older.id,
      kind: "epub",
      cfi: PAGE_TWO,
      colour: "YELLOW",
      text: "o2",
    });

    const groups = await library.highlightsByBook();

    expect(groups.map(({ book, highlights }) => [book.title, highlights.length])).toEqual([
      ["Older", 2],
      ["Newer", 1],
      ["Quiet", 1],
    ]);
  });

  it("leave out a Book whose Highlights were all deleted", async () => {
    const library = await freshLibrary();
    const book = await bookIn(library, { title: "Cleared" });
    const highlight = await addOne(library, {
      bookId: book.id,
      kind: "epub",
      cfi: OPENING,
      colour: "YELLOW",
      text: "x",
    });

    await library.deleteHighlight(highlight.id);

    expect(await library.highlightsByBook()).toEqual([]);
  });

  it("keep a Removed Book's Highlights, placed and flagged, until its file is imported again", async () => {
    const library = await freshLibrary();
    const file = buildEpub({ ...TWO_CHAPTERS, title: "Gone" });
    const book = await importOne(library, file);
    await addOne(library, {
      bookId: book.id,
      kind: "epub",
      cfi: CHAPTER_TWO,
      colour: "PINK",
      text: "kept",
    });

    await library.remove(book.id);
    expect(await library.highlightsByBook()).toMatchObject([
      {
        book: { id: book.id, title: "Gone", author: null },
        removed: true,
        highlights: [{ text: "kept", place: { page: 4, chapter: 2 } }],
      },
    ]);

    await importOne(library, file);
    expect(await library.highlightsByBook()).toMatchObject([{ removed: false }]);
  });
});

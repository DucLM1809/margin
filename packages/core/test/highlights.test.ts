import { isRangeCfi, type RangeCfi } from "@margin/epub";
import { Dexie } from "dexie";
import { describe, expect, it } from "vitest";
import type { Highlight, Library, NewHighlight } from "../src/index";
import { buildEpub, text } from "./epub-builder";
import { freshLibrary, importOne } from "./library-helper";

const TWO_CHAPTERS = {
  title: "Two Chapters",
  chapters: [
    { title: "One", body: `<p>${text(3 * 1024)}</p>` },
    { title: "Two", body: `<p>${text(2 * 1024)}</p>` },
  ],
};

/**
 * Range CFI of characters `start` to `end` in the one paragraph of spine item
 * `spine` (0-based) of a Book made by buildEpub (see cfiAt).
 */
function rangeAt({ spine, start, end }: { spine: number; start: number; end: number }): RangeCfi {
  const cfi = `epubcfi(/6/${2 * spine + 2}!/4/2,/1:${start},/1:${end})`;
  if (!isRangeCfi(cfi)) throw new Error(`Not a range CFI: ${cfi}`);
  return cfi;
}

const PASSAGE = rangeAt({ spine: 0, start: 10, end: 60 });
const INSIDE = rangeAt({ spine: 0, start: 20, end: 30 });
const LATER = rangeAt({ spine: 1, start: 5, end: 25 });

async function bookIn(library: Library) {
  return importOne(library, buildEpub(TWO_CHAPTERS));
}

/** Add a Highlight that must be made, and return it. */
async function addOne(library: Library, highlight: NewHighlight): Promise<Highlight> {
  const added = await library.addHighlight(highlight);
  if (!added) throw new Error("Highlight not made");
  return added;
}

describe("Highlights", () => {
  it("are none for a Book never highlighted", async () => {
    const library = await freshLibrary();
    const book = await bookIn(library);

    expect(await library.highlights(book.id)).toEqual([]);
  });

  it("keep their text range, colour and quoted text", async () => {
    const library = await freshLibrary();
    const book = await bookIn(library);

    const highlight = await addOne(library, {
      bookId: book.id,
      cfi: PASSAGE,
      colour: "GREEN",
      text: "a passage worth keeping",
    });

    expect(highlight).toMatchObject({
      bookId: book.id,
      cfi: PASSAGE,
      colour: "GREEN",
      text: "a passage worth keeping",
    });
    expect(highlight.id).toMatch(/^[0-9a-f-]{36}$/);
    expect(await library.highlights(book.id)).toEqual([highlight]);
  });

  it("overlap without merging, listed oldest first so the newest is drawn on top", async () => {
    const library = await freshLibrary();
    const book = await bookIn(library);

    const later = await addOne(library, {
      bookId: book.id,
      cfi: LATER,
      colour: "PINK",
      text: "later",
    });
    const outer = await addOne(library, {
      bookId: book.id,
      cfi: PASSAGE,
      colour: "YELLOW",
      text: "outer",
    });
    const inner = await addOne(library, {
      bookId: book.id,
      cfi: INSIDE,
      colour: "GREEN",
      text: "inner",
    });

    expect((await library.highlights(book.id)).map(({ id }) => id)).toEqual([
      later.id,
      outer.id,
      inner.id,
    ]);
  });

  it("change colour in place, staying under the Highlights made after them", async () => {
    const library = await freshLibrary();
    const book = await bookIn(library);
    const outer = await addOne(library, {
      bookId: book.id,
      cfi: PASSAGE,
      colour: "YELLOW",
      text: "outer",
    });
    const inner = await addOne(library, {
      bookId: book.id,
      cfi: INSIDE,
      colour: "GREEN",
      text: "inner",
    });

    await library.recolourHighlight({ highlightId: outer.id, colour: "PINK" });

    expect(await library.highlights(book.id)).toMatchObject([
      { id: outer.id, colour: "PINK", cfi: PASSAGE, text: "outer" },
      { id: inner.id, colour: "GREEN" },
    ]);
  });

  it("can be deleted, leaving the others", async () => {
    const library = await freshLibrary();
    const book = await bookIn(library);
    const kept = await addOne(library, {
      bookId: book.id,
      cfi: PASSAGE,
      colour: "YELLOW",
      text: "kept",
    });
    const deleted = await addOne(library, {
      bookId: book.id,
      cfi: INSIDE,
      colour: "GREEN",
      text: "deleted",
    });

    await library.deleteHighlight(deleted.id);

    expect(await library.highlights(book.id)).toEqual([kept]);
  });

  it("belong to their own Book", async () => {
    const library = await freshLibrary();
    const marked = await importOne(library, buildEpub({ ...TWO_CHAPTERS, title: "Marked" }));
    const other = await importOne(library, buildEpub({ ...TWO_CHAPTERS, title: "Other" }));

    await library.addHighlight({ bookId: marked.id, cfi: PASSAGE, colour: "PINK", text: "x" });

    expect(await library.highlights(marked.id)).toHaveLength(1);
    expect(await library.highlights(other.id)).toEqual([]);
  });

  it("can't be made in a Book that isn't in the library", async () => {
    const library = await freshLibrary();

    expect(
      await library.addHighlight({
        bookId: "no-such-book",
        cfi: PASSAGE,
        colour: "PINK",
        text: "x",
      }),
    ).toBeNull();
    expect(await library.highlights("no-such-book")).toEqual([]);
  });

  it("leave out a stored row that isn't a whole Highlight", async () => {
    const name = `test-${crypto.randomUUID()}`;
    const library = await freshLibrary(name);
    const book = await bookIn(library);
    const kept = await addOne(library, {
      bookId: book.id,
      cfi: PASSAGE,
      colour: "PINK",
      text: "x",
    });
    const db = new Dexie(name);
    await db.open();
    await db.table("highlights").bulkAdd([
      { ...kept, id: crypto.randomUUID(), colour: "ORANGE" },
      { ...kept, id: crypto.randomUUID(), cfi: "epubcfi(/6/2!/4/2/1:10)" },
      { id: "not-a-uuid", bookId: book.id },
    ]);
    db.close();

    expect(await library.highlights(book.id)).toEqual([kept]);
  });

  it("survive closing and reopening the library", async () => {
    const name = `test-${crypto.randomUUID()}`;
    const library = await freshLibrary(name);
    const book = await bookIn(library);
    await library.addHighlight({ bookId: book.id, cfi: PASSAGE, colour: "YELLOW", text: "x" });
    const saved = await library.highlights(book.id);
    library.close();

    const reopened = await freshLibrary(name);

    expect(await reopened.highlights(book.id)).toEqual(saved);
  });
});

describe("Remove", () => {
  it("keeps a Book's Highlights, and importing the file again brings them back", async () => {
    const library = await freshLibrary();
    const file = buildEpub(TWO_CHAPTERS);
    const book = await importOne(library, file);
    await library.addHighlight({ bookId: book.id, cfi: PASSAGE, colour: "YELLOW", text: "x" });
    await library.addHighlight({ bookId: book.id, cfi: LATER, colour: "PINK", text: "y" });
    const saved = await library.highlights(book.id);

    await library.remove(book.id);
    expect(await library.highlights(book.id)).toEqual(saved);
    expect(
      await library.addHighlight({ bookId: book.id, cfi: INSIDE, colour: "GREEN", text: "z" }),
    ).toBeNull();

    await importOne(library, file);
    expect(await library.highlights(book.id)).toEqual(saved);
  });
});

describe("Notes", () => {
  it("are none on a new Highlight", async () => {
    const library = await freshLibrary();
    const book = await bookIn(library);

    const highlight = await addOne(library, {
      bookId: book.id,
      cfi: PASSAGE,
      colour: "YELLOW",
      text: "x",
    });

    expect(highlight.note).toBeNull();
  });

  it("can be written on a Highlight, then edited", async () => {
    const library = await freshLibrary();
    const book = await bookIn(library);
    const highlight = await addOne(library, {
      bookId: book.id,
      cfi: PASSAGE,
      colour: "GREEN",
      text: "x",
    });

    await library.setNote({ highlightId: highlight.id, note: "First thought." });
    expect(await library.highlights(book.id)).toMatchObject([
      { id: highlight.id, colour: "GREEN", note: "First thought." },
    ]);

    await library.setNote({ highlightId: highlight.id, note: "Second thought.\n\nLonger." });
    expect(await library.highlights(book.id)).toMatchObject([
      { id: highlight.id, note: "Second thought.\n\nLonger." },
    ]);
  });

  it("belong to one Highlight only", async () => {
    const library = await freshLibrary();
    const book = await bookIn(library);
    const noted = await addOne(library, {
      bookId: book.id,
      cfi: PASSAGE,
      colour: "YELLOW",
      text: "a",
    });
    const plain = await addOne(library, {
      bookId: book.id,
      cfi: INSIDE,
      colour: "PINK",
      text: "b",
    });

    await library.setNote({ highlightId: noted.id, note: "Only here." });

    expect(await library.highlights(book.id)).toMatchObject([
      { id: noted.id, note: "Only here." },
      { id: plain.id, note: null },
    ]);
  });

  it("can be cleared, keeping the Highlight", async () => {
    const library = await freshLibrary();
    const book = await bookIn(library);
    const highlight = await addOne(library, {
      bookId: book.id,
      cfi: PASSAGE,
      colour: "PINK",
      text: "x",
    });
    await library.setNote({ highlightId: highlight.id, note: "Gone soon." });

    await library.clearNote(highlight.id);

    expect(await library.highlights(book.id)).toMatchObject([
      { id: highlight.id, colour: "PINK", note: null },
    ]);
  });

  it("are never blank: writing one with only whitespace clears it", async () => {
    const library = await freshLibrary();
    const book = await bookIn(library);
    const highlight = await addOne(library, {
      bookId: book.id,
      cfi: PASSAGE,
      colour: "PINK",
      text: "x",
    });
    await library.setNote({ highlightId: highlight.id, note: "Kept until blanked." });

    await library.setNote({ highlightId: highlight.id, note: "  \n " });

    expect(await library.highlights(book.id)).toMatchObject([{ id: highlight.id, note: null }]);
  });

  it("go with their Highlight when it is deleted", async () => {
    const library = await freshLibrary();
    const book = await bookIn(library);
    const highlight = await addOne(library, {
      bookId: book.id,
      cfi: PASSAGE,
      colour: "YELLOW",
      text: "x",
    });
    await library.setNote({ highlightId: highlight.id, note: "Goes with it." });

    await library.deleteHighlight(highlight.id);

    expect(await library.highlights(book.id)).toEqual([]);
    // Highlighting the same text again starts without a Note.
    const again = await addOne(library, {
      bookId: book.id,
      cfi: PASSAGE,
      colour: "YELLOW",
      text: "x",
    });
    expect(again.note).toBeNull();
  });

  it("change a Highlight's last update but not its place among the others", async () => {
    const library = await freshLibrary();
    const book = await bookIn(library);
    const outer = await addOne(library, {
      bookId: book.id,
      cfi: PASSAGE,
      colour: "YELLOW",
      text: "a",
    });
    const inner = await addOne(library, {
      bookId: book.id,
      cfi: INSIDE,
      colour: "GREEN",
      text: "b",
    });

    await library.setNote({ highlightId: outer.id, note: "Later thought." });

    const [noted, other] = await library.highlights(book.id);
    expect([noted?.id, other?.id]).toEqual([outer.id, inner.id]);
    expect(noted?.updatedAt).toBeGreaterThan(inner.createdAt);
    expect(noted?.createdAt).toBe(outer.createdAt);
  });

  it("are read as none from a Highlight stored before Notes existed", async () => {
    const name = `test-${crypto.randomUUID()}`;
    const library = await freshLibrary(name);
    const book = await bookIn(library);
    const kept = await addOne(library, {
      bookId: book.id,
      cfi: PASSAGE,
      colour: "PINK",
      text: "x",
    });
    const db = new Dexie(name);
    await db.open();
    const { note: _note, ...older } = kept;
    await db.table("highlights").put(older);
    db.close();

    expect(await library.highlights(book.id)).toEqual([{ ...kept, note: null }]);
  });

  it("survive Remove and come back with the Book", async () => {
    const library = await freshLibrary();
    const file = buildEpub(TWO_CHAPTERS);
    const book = await importOne(library, file);
    const highlight = await addOne(library, {
      bookId: book.id,
      cfi: PASSAGE,
      colour: "YELLOW",
      text: "x",
    });
    await library.setNote({ highlightId: highlight.id, note: "Still here." });

    await library.remove(book.id);
    await importOne(library, file);

    expect(await library.highlights(book.id)).toMatchObject([{ note: "Still here." }]);
  });
});

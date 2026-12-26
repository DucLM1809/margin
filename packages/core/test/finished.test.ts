import { isRangeCfi, type RangeCfi } from "@margin/epub";
import { describe, expect, it } from "vitest";
import { SOMETHING_NEW_LIMIT, type Highlight, type Library, type NewHighlight } from "../src/index";
import { buildEpub, cfiAt, text } from "./epub-builder";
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

async function bookIn(library: Library, title: string) {
  return importOne(library, buildEpub({ ...TWO_CHAPTERS, title }));
}

async function addOne(library: Library, highlight: NewHighlight): Promise<Highlight> {
  const added = await library.addHighlight(highlight);
  if (!added) throw new Error("Highlight not made");
  return added;
}

/** Highlight `count` passages of a Book, in text order, as "passage 1", "passage 2"… */
async function highlightPassages(
  library: Library,
  { bookId, count }: { bookId: string; count: number },
) {
  const made: Highlight[] = [];
  for (let index = 0; index < count; index++) {
    const start = 10 + index * 100;
    made.push(
      await addOne(library, {
        bookId,
        kind: "epub",
        cfi: rangeAt({ spine: 0, start, end: start + 20 }),
        colour: "GREEN",
        text: `passage ${index + 1}`,
      }),
    );
  }
  return made;
}

async function finishedOf(library: Library, bookId: string) {
  const finished = await library.finishedBook(bookId);
  if (!finished) throw new Error("No Finished book");
  return finished;
}

describe("Finished book", () => {
  it("counts the Book's Highlights and Notes, not other Books'", async () => {
    const library = await freshLibrary();
    const book = await bookIn(library, "Finished One");
    const other = await bookIn(library, "Other");
    const [first, , third] = await highlightPassages(library, { bookId: book.id, count: 3 });
    const [elsewhere] = await highlightPassages(library, { bookId: other.id, count: 1 });
    if (!first || !third || !elsewhere) throw new Error("Highlights not made");
    await library.setNote({ highlightId: first.id, note: "One thought." });
    await library.setNote({ highlightId: third.id, note: "Another." });
    await library.setNote({ highlightId: elsewhere.id, note: "Not this Book." });
    await library.markFinished(book.id);

    const finished = await finishedOf(library, book.id);

    expect(finished.book).toMatchObject({ id: book.id, title: "Finished One", status: "FINISHED" });
    expect(finished.highlightCount).toBe(3);
    expect(finished.noteCount).toBe(2);
  });

  it("features the longest Note, with its passage and place", async () => {
    const library = await freshLibrary();
    const book = await bookIn(library, "Finished One");
    const [first, second, third] = await highlightPassages(library, { bookId: book.id, count: 3 });
    if (!first || !second || !third) throw new Error("Highlights not made");
    await library.setNote({ highlightId: first.id, note: "Short." });
    await library.setNote({ highlightId: second.id, note: "The longest Note of them all." });
    await library.setNote({ highlightId: third.id, note: "Middling note." });

    const { featuredNote } = await finishedOf(library, book.id);

    expect(featuredNote).toMatchObject({
      id: second.id,
      text: "passage 2",
      note: "The longest Note of them all.",
      place: { page: 1, chapter: 1 },
    });
  });

  it("features the most recently updated of the longest Notes when they tie", async () => {
    const library = await freshLibrary();
    const book = await bookIn(library, "Finished One");
    const [first, second] = await highlightPassages(library, { bookId: book.id, count: 2 });
    if (!first || !second) throw new Error("Highlights not made");
    await library.setNote({ highlightId: first.id, note: "Same length A" });
    await library.setNote({ highlightId: second.id, note: "Same length B" });

    expect((await finishedOf(library, book.id)).featuredNote?.id).toBe(second.id);

    // Editing the older Note makes it the most recently updated.
    await library.setNote({ highlightId: first.id, note: "Same length C" });

    expect((await finishedOf(library, book.id)).featuredNote).toMatchObject({
      id: first.id,
      note: "Same length C",
    });
  });

  it("features the most recent Highlight when the Book has no Notes", async () => {
    const library = await freshLibrary();
    const book = await bookIn(library, "Finished One");
    // The most recent Highlight comes earliest in the text.
    const latest = await addOne(library, {
      bookId: book.id,
      kind: "epub",
      cfi: rangeAt({ spine: 1, start: 10, end: 30 }),
      colour: "PINK",
      text: "later in the Book",
    });
    const newest = await addOne(library, {
      bookId: book.id,
      kind: "epub",
      cfi: rangeAt({ spine: 0, start: 10, end: 30 }),
      colour: "YELLOW",
      text: "early on",
    });

    const finished = await finishedOf(library, book.id);

    expect(latest.createdAt).toBeLessThan(newest.createdAt);
    expect(finished.noteCount).toBe(0);
    expect(finished.featuredNote).toMatchObject({ id: newest.id, text: "early on", note: null });
  });

  it("features nothing when the Book has no Highlights", async () => {
    const library = await freshLibrary();
    const book = await bookIn(library, "Finished One");

    const finished = await finishedOf(library, book.id);

    expect(finished.highlightCount).toBe(0);
    expect(finished.noteCount).toBe(0);
    expect(finished.featuredNote).toBeNull();
  });

  it("suggests up to three New Books, the most recently added first", async () => {
    const library = await freshLibrary();
    const book = await bookIn(library, "Finished One");
    const reading = await bookIn(library, "Reading");
    const added = [];
    for (const title of ["New 1", "New 2", "New 3", "New 4"])
      added.push(await bookIn(library, title));
    const removed = await bookIn(library, "Removed");
    const finishedToo = await bookIn(library, "Also Finished");
    await library.recordPosition({
      bookId: reading.id,
      kind: "epub",
      cfi: cfiAt({ spine: 0, offset: 1100 }),
      cause: "page-turn",
    });
    await library.remove(removed.id);
    await library.markFinished(finishedToo.id);
    await library.markFinished(book.id);

    const { somethingNew } = await finishedOf(library, book.id);

    expect(somethingNew).toHaveLength(SOMETHING_NEW_LIMIT);
    expect(somethingNew.map(({ title }) => title)).toEqual(["New 4", "New 3", "New 2"]);
  });

  it("suggests no Books when none is New", async () => {
    const library = await freshLibrary();
    const book = await bookIn(library, "Finished One");
    await library.markFinished(book.id);

    expect((await finishedOf(library, book.id)).somethingNew).toEqual([]);
  });

  it("is null for a Removed Book and for one that isn't in the library", async () => {
    const library = await freshLibrary();
    const book = await bookIn(library, "Finished One");
    await library.markFinished(book.id);
    await library.remove(book.id);

    expect(await library.finishedBook(book.id)).toBeNull();
    expect(await library.finishedBook("no-such-book")).toBeNull();
  });
});

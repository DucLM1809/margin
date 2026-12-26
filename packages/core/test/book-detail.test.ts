import { isRangeCfi, type RangeCfi } from "@margin/epub";
import { describe, expect, it } from "vitest";
import { LATEST_HIGHLIGHTS, type Highlight, type Library, type NewHighlight } from "../src/index";
import { buildEpub, cfiAt, text } from "./epub-builder";
import { freshLibrary, importOne } from "./library-helper";

// "One" fills Pages 1–3, "Two" starts Page 4 and fills Pages 4–5, "Three"
// starts Page 6 and ends partway through Page 7.
const THREE_CHAPTERS = {
  title: "Three Chapters",
  author: "Ann Author",
  chapters: [
    { title: "One", body: `<p>${text(3 * 1024)}</p>` },
    { title: "Two", body: `<p>${text(2 * 1024)}</p>` },
    { title: "Three", body: `<p>${text(1024 + 100)}</p>` },
  ],
};

/** Range CFI of characters `start` to `end` in the one paragraph of spine item `spine` (0-based). */
function rangeAt({ spine, start, end }: { spine: number; start: number; end: number }): RangeCfi {
  const cfi = `epubcfi(/6/${2 * spine + 2}!/4/2,/1:${start},/1:${end})`;
  if (!isRangeCfi(cfi)) throw new Error(`Not a range CFI: ${cfi}`);
  return cfi;
}

async function addOne(library: Library, highlight: NewHighlight): Promise<Highlight> {
  const added = await library.addHighlight(highlight);
  if (!added) throw new Error("Highlight not made");
  return added;
}

async function detailOf(library: Library, bookId: string) {
  const detail = await library.bookDetail(bookId);
  if (!detail) throw new Error("No Book detail");
  return detail;
}

describe("Book detail", () => {
  it("leave out deleted Highlights, here, on the Finished screen and in Export", async () => {
    const library = await freshLibrary();
    const book = await importOne(library, buildEpub(THREE_CHAPTERS));
    const kept = await addOne(library, {
      bookId: book.id,
      kind: "epub",
      cfi: rangeAt({ spine: 0, start: 10, end: 60 }),
      colour: "YELLOW",
      text: "kept",
    });
    const deleted = await addOne(library, {
      bookId: book.id,
      kind: "epub",
      cfi: rangeAt({ spine: 1, start: 5, end: 25 }),
      colour: "GREEN",
      text: "deleted",
    });
    await library.setNote({ highlightId: deleted.id, note: "A long note that would be featured" });
    await library.markFinished(book.id);

    await library.deleteHighlight(deleted.id);

    const detail = await library.bookDetail(book.id);
    expect(detail?.highlightCount).toBe(1);
    expect(detail?.latestHighlights.map(({ id }) => id)).toEqual([kept.id]);
    const finished = await library.finishedBook(book.id);
    expect(finished).toMatchObject({ highlightCount: 1, noteCount: 0 });
    expect(finished?.featuredNote?.id).toBe(kept.id);
    const exported = await library.exportNotes({
      scope: { kind: "all" },
      date: new Date(2026, 11, 4),
    });
    expect(exported?.markdown).toContain("kept");
    expect(exported?.markdown).not.toContain("deleted");
  });

  it("holds the Book's facts, status and its contents with each chapter's start Page", async () => {
    const library = await freshLibrary();
    const book = await importOne(library, buildEpub(THREE_CHAPTERS));

    const detail = await detailOf(library, book.id);

    expect(detail.book).toEqual(book);
    expect(detail.book).toMatchObject({
      title: "Three Chapters",
      author: "Ann Author",
      status: "NEW",
      chapterCount: 3,
      pageCount: 7,
      progress: null,
    });
    expect(detail.chapters.map(({ title, page }) => ({ title, page }))).toEqual([
      { title: "One", page: 1 },
      { title: "Two", page: 4 },
      { title: "Three", page: 6 },
    ]);
    expect(detail.highlightCount).toBe(0);
    expect(detail.latestHighlights).toEqual([]);
  });

  it("shows how far the reader has got", async () => {
    const library = await freshLibrary();
    const book = await importOne(library, buildEpub(THREE_CHAPTERS));
    await library.recordPosition({
      bookId: book.id,
      kind: "epub",
      cfi: cfiAt({ spine: 1, offset: 1500 }),
      cause: "page-turn",
    });

    const detail = await detailOf(library, book.id);

    expect(detail.book.status).toBe("READING");
    expect(detail.book.progress).toEqual({ chapter: 2, page: 5, fraction: 4 / 6 });
  });

  it("counts every Highlight and lists the latest ones first, with their Notes and Pages", async () => {
    const library = await freshLibrary();
    const book = await importOne(library, buildEpub(THREE_CHAPTERS));
    const other = await importOne(library, buildEpub({ ...THREE_CHAPTERS, title: "Other" }));
    const made: Highlight[] = [];
    // Made in an order that differs from the order of the text.
    for (const [spine, start] of [
      [2, 10],
      [0, 10],
      [1, 10],
      [0, 1100],
    ] as const) {
      made.push(
        await addOne(library, {
          bookId: book.id,
          kind: "epub",
          cfi: rangeAt({ spine, start, end: start + 20 }),
          colour: "YELLOW",
          text: `passage ${made.length + 1}`,
        }),
      );
    }
    await addOne(library, {
      bookId: other.id,
      kind: "epub",
      cfi: rangeAt({ spine: 0, start: 10, end: 30 }),
      colour: "PINK",
      text: "elsewhere",
    });
    const [, , third, fourth] = made;
    if (!third || !fourth) throw new Error("Highlights not made");
    await library.setNote({ highlightId: third.id, note: "A thought." });

    const detail = await detailOf(library, book.id);

    expect(detail.highlightCount).toBe(4);
    expect(detail.latestHighlights).toHaveLength(LATEST_HIGHLIGHTS);
    expect(detail.latestHighlights.map(({ text }) => text)).toEqual([
      "passage 4",
      "passage 3",
      "passage 2",
    ]);
    expect(detail.latestHighlights[0]).toMatchObject({
      id: fourth.id,
      note: null,
      place: { page: 2, chapter: 1 },
    });
    expect(detail.latestHighlights[1]).toMatchObject({
      id: third.id,
      note: "A thought.",
      place: { page: 4, chapter: 2 },
    });
  });

  it("is null for a Removed Book and for one that isn't in the library", async () => {
    const library = await freshLibrary();
    const book = await importOne(library, buildEpub(THREE_CHAPTERS));
    await library.remove(book.id);

    expect(await library.bookDetail(book.id)).toBeNull();
    expect(await library.bookDetail("no-such-book")).toBeNull();
  });
});

describe("opening a Book somewhere other than its Reading position", () => {
  it("opens at the first Screen, forgetting the Reading position, keeping a Finished Book Finished", async () => {
    const library = await freshLibrary();
    const book = await importOne(library, buildEpub(THREE_CHAPTERS));
    const last = cfiAt({ spine: 2, offset: 1100 });
    await library.recordPosition({ bookId: book.id, kind: "epub", cfi: last, cause: "page-turn" });
    await library.markFinished(book.id);

    const outcome = await library.open(book.id, { kind: "start" });

    if (outcome.status !== "opened") throw new Error("Not opened");
    // No position: the reader opens at the first Screen and saves it from there.
    expect(outcome.reading.position).toBeNull();
    expect(outcome.reading.opening).toEqual({ chapter: 1, page: 1, fraction: 0 });
    expect(outcome.reading.book.status).toBe("FINISHED");
    const detail = await detailOf(library, book.id);
    expect(detail.book.status).toBe("FINISHED");
    expect(detail.book.progress).toBeNull();
  });

  it("sets a Read again Book back to Reading on the next Page turn", async () => {
    const library = await freshLibrary();
    const book = await importOne(library, buildEpub(THREE_CHAPTERS));
    await library.markFinished(book.id);
    await library.open(book.id, { kind: "start" });

    await library.recordPosition({
      bookId: book.id,
      kind: "epub",
      cfi: cfiAt({ spine: 0, offset: 1100 }),
      cause: "page-turn",
    });

    expect((await detailOf(library, book.id)).book.status).toBe("READING");
  });

  it("opens at a chapter's start, saved as the Reading position, without changing Book status", async () => {
    const library = await freshLibrary();
    const book = await importOne(library, buildEpub(THREE_CHAPTERS));

    const outcome = await library.open(book.id, { kind: "chapter", chapter: 2 });

    if (outcome.status !== "opened" || outcome.reading.kind !== "epub") {
      throw new Error("Not opened");
    }
    expect(outcome.reading.position).toBe(outcome.reading.chapters[1]?.start);
    expect(outcome.reading.opening).toEqual({ chapter: 2, page: 4, fraction: 3 / 6 });
    const detail = await detailOf(library, book.id);
    expect(detail.book.status).toBe("NEW");
    expect(detail.book.progress).toEqual({ chapter: 2, page: 4, fraction: 3 / 6 });
  });

  it("opens at the Reading position when the chapter isn't in the Book's contents", async () => {
    const library = await freshLibrary();
    const book = await importOne(library, buildEpub(THREE_CHAPTERS));
    const cfi = cfiAt({ spine: 1, offset: 1500 });
    await library.recordPosition({ bookId: book.id, kind: "epub", cfi, cause: "page-turn" });

    const outcome = await library.open(book.id, { kind: "chapter", chapter: 9 });

    if (outcome.status !== "opened" || outcome.reading.kind !== "epub") {
      throw new Error("Not opened");
    }
    expect(outcome.reading.position).toBe(cfi);
  });
});

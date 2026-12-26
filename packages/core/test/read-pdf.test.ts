import { describe, expect, it } from "vitest";
import type { Library, OpenAt, PdfReading } from "../src/index";
import { fixture } from "./fixtures";
import { freshLibrary, importOne } from "./library-helper";

async function openPdf({
  library,
  bookId,
  at,
}: {
  library: Library;
  bookId: string;
  at?: OpenAt;
}): Promise<PdfReading> {
  const outcome = await library.open(bookId, at);
  if (outcome.status !== "opened" || outcome.reading.kind !== "pdf") {
    throw new Error(`Open failed: ${JSON.stringify(outcome)}`);
  }
  return outcome.reading;
}

async function onePdf() {
  const library = await freshLibrary();
  const file = await fixture("text-with-outline.pdf");
  const { id: bookId } = await importOne(library, file);
  return { library, file, bookId };
}

describe("Reading a PDF Book", () => {
  it("opens with its file, outline and Pages, at no Reading position yet", async () => {
    const { library, file, bookId } = await onePdf();

    const reading = await openPdf({ library, bookId });

    expect(reading).toMatchObject({
      pageCount: 15,
      position: null,
      opening: { chapter: 1, page: 1, fraction: 0 },
    });
    expect(reading.file.type).toBe("application/pdf");
    expect(reading.file.size).toBe(file.size);
    // Chapter 1 runs from Page 8 to Page 11.
    expect(reading.locate(9)).toEqual({
      page: 9,
      pageCount: 15,
      chapter: { number: 5, title: "Chapter 1", page: 2, pageCount: 4 },
      fraction: 8 / 14,
    });
    expect((await library.recent()).map(({ id }) => id)).toEqual([bookId]);
  });

  it("reopens at the Page last turned to, and is being read", async () => {
    const { library, bookId } = await onePdf();
    await library.recordPosition({ bookId, cause: "layout", kind: "pdf", page: 1, offset: 0 });
    expect(await library.books()).toMatchObject([{ status: "NEW" }]);

    await library.recordPosition({ bookId, cause: "page-turn", kind: "pdf", page: 9, offset: 0 });
    // Laid out again as a Spread, which starts a Page earlier.
    await library.recordPosition({ bookId, cause: "layout", kind: "pdf", page: 8, offset: 0 });

    const { position, opening } = await openPdf({ library, bookId });
    expect(position).toEqual({ kind: "pdf", page: 9, offset: 0 });
    expect(opening).toEqual({ chapter: 5, page: 9, fraction: 8 / 14 });
    expect(await library.books()).toMatchObject([
      { status: "READING", progress: { chapter: 5, page: 9, fraction: 8 / 14 } },
    ]);
  });

  it("opens at a chapter's Page, or at the start again", async () => {
    const { library, bookId } = await onePdf();

    const atChapter = await openPdf({ library, bookId, at: { kind: "chapter", chapter: 6 } });
    expect(atChapter.position).toEqual({ kind: "pdf", page: 12, offset: 0 });

    const atStart = await openPdf({ library, bookId, at: { kind: "start" } });
    expect(atStart.position).toBeNull();
  });

  it("keeps its Reading position when Removed and imported again", async () => {
    const { library, file, bookId } = await onePdf();
    await library.recordPosition({ bookId, cause: "page-turn", kind: "pdf", page: 5, offset: 0 });
    await library.remove(bookId);

    await importOne(library, file);

    expect((await openPdf({ library, bookId })).position).toMatchObject({ page: 5 });
  });

  it("never takes a CFI as its Reading position", async () => {
    const { library, bookId } = await onePdf();

    await library.recordPosition({
      bookId,
      cause: "page-turn",
      kind: "epub",
      cfi: "epubcfi(/6/2!/4/2/1:0)",
    });

    expect((await openPdf({ library, bookId })).position).toBeNull();
    expect(await library.books()).toMatchObject([{ status: "NEW", progress: null }]);
  });
});

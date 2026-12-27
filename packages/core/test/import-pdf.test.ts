import { afterEach, assert, describe, expect, it, vi } from "vitest";
import { buildEpub } from "./epub-builder";
import { fixture, type FixtureName } from "./fixtures";
import { freshLibrary, importOne } from "./library-helper";

// Worked out with pypdf and shasum, not Margin's code (see fixtures/pdf/README.md).
const FIXTURES: {
  name: FixtureName;
  title: string;
  author: string | null;
  language: string | null;
  pageCount: number;
  contentHash: string;
  outline: string[];
}[] = [
  {
    name: "text-with-outline.pdf",
    title: "Frankenstein: Letters and Two Chapters",
    author: "Mary Shelley",
    language: "en-GB",
    pageCount: 15,
    contentHash: "25a0ec515d5fb184ef3ed9141ea362a462ef3f50e1924666aa81e1169efa03a1",
    outline: [
      "1 Title page",
      "2 Letters",
      "  2 Letter 1",
      "  5 Letter 2",
      "8 Chapter 1",
      "12 Chapter 2",
    ],
  },
  {
    name: "text-without-outline.pdf",
    title: "text-without-outline",
    author: null,
    language: null,
    pageCount: 3,
    contentHash: "1654f4a55d2526b6f54a481bfd469fd56b59d35b2e59d1849c8e47437d131396",
    outline: [],
  },
  {
    // Half its Pages are pictures: not more than half, so it is accepted.
    name: "partly-scanned.pdf",
    title: "Partly Scanned",
    author: "Mary Shelley",
    language: null,
    pageCount: 4,
    contentHash: "f8bb38856ea95436cd5e66a2697c267675aadc0b31dc2020c556c11d04831f19",
    outline: [],
  },
  {
    // Its text is readable only through one of pdf.js's own character maps.
    name: "synthetic/japanese.pdf",
    title: "吾輩は猫である",
    author: "夏目漱石",
    language: null,
    pageCount: 1,
    contentHash: "f002160ffb094367d35e8ee628848951c941bd1440ba2d6e23c10b3a8c932acf",
    outline: [],
  },
];

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

/** A fixture with some of its bytes changed for as many others. */
async function withBytes({
  name,
  from,
  to,
}: {
  name: FixtureName;
  from: string;
  to: string;
}): Promise<File> {
  // Latin-1 keeps every byte one character.
  const text = new TextDecoder("latin1").decode(await (await fixture(name)).arrayBuffer());
  const at = text.indexOf(from);
  if (at < 0 || from.length !== to.length) throw new Error(`Can't change ${from} in ${name}`);
  const bytes = new Uint8Array(await (await fixture(name)).arrayBuffer());
  bytes.set(new TextEncoder().encode(to), at);
  return new File([bytes], name);
}

/** Four Pages of text in two branches of two, one Page's object left out. */
function pdfMissingPage(missing: number): File {
  const page = (number: number) =>
    number === missing
      ? null
      : `<< /Type /Page /Parent ${number <= 2 ? 3 : 4} 0 R /MediaBox [0 0 200 300] /Contents 5 0 R /Resources << /Font << /F1 6 0 R >> >> >>`;
  const text = "BT /F1 12 Tf 20 200 Td (A page of text) Tj ET";
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Count 4 /Kids [3 0 R 4 0 R] >>",
    "<< /Type /Pages /Parent 2 0 R /Count 2 /Kids [7 0 R 8 0 R] >>",
    "<< /Type /Pages /Parent 2 0 R /Count 2 /Kids [9 0 R 10 0 R] >>",
    `<< /Length ${text.length} >>\nstream\n${text}\nendstream`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    ...[1, 2, 3, 4].map(page),
  ];
  let body = "%PDF-1.7\n";
  const table = objects.map((object, index) => {
    if (object === null) return "0000000000 00000 f \n";
    const offset = body.length;
    body += `${index + 1} 0 obj\n${object}\nendobj\n`;
    return `${String(offset).padStart(10, "0")} 00000 n \n`;
  });
  const size = objects.length + 1;
  return new File(
    [
      `${body}xref\n0 ${size}\n0000000000 65535 f \n${table.join("")}`,
      `trailer\n<< /Size ${size} /Root 1 0 R >>\nstartxref\n${body.length}\n%%EOF`,
    ],
    "missing-page.pdf",
  );
}

/** Start the next worker from another script. */
function nextWorkerFrom(url: string): void {
  const RealWorker = window.Worker;
  vi.spyOn(window, "Worker").mockImplementationOnce(function () {
    return new RealWorker(url, { type: "module" });
  });
}

describe("Importing a PDF", () => {
  it.each(FIXTURES)("$name becomes a New PDF Book with its facts", async (expected) => {
    const library = await freshLibrary();

    const book = await importOne(library, await fixture(expected.name));

    expect(book).toMatchObject({
      kind: "pdf",
      title: expected.title,
      author: expected.author,
      language: expected.language,
      chapterCount: expected.outline.length,
      pageCount: expected.pageCount,
      contentHash: expected.contentHash,
      status: "NEW",
      cover: { kind: "image" },
      progress: null,
    });
    expect(await library.books()).toEqual([book]);
    const chapters = await library.chapters(book.id);
    expect(
      chapters.map(({ title, depth, page }) => `${"  ".repeat(depth)}${page} ${title}`),
    ).toEqual(expected.outline);
    expect((await library.bookDetail(book.id))?.chapters).toEqual(chapters);
  });

  it("draws its first Page as its cover, in the page's shape", async () => {
    const library = await freshLibrary();
    const book = await importOne(library, await fixture("text-with-outline.pdf"));

    const cover = await library.cover(book.id);

    assert(cover, "expected a cover image");
    expect(cover.type).toBe("image/jpeg");
    const bitmap = await createImageBitmap(cover);
    // The fixture's pages are A5.
    expect(bitmap.width / bitmap.height).toBeCloseTo(148 / 210, 2);
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
    const context = canvas.getContext("2d");
    assert(context, "expected a 2d context");
    context.drawImage(bitmap, 0, 0);
    // Its title page is dark green, not a blank sheet.
    const [red = 255, green = 0, blue = 255] = context.getImageData(5, 5, 1, 1).data;
    expect(red).toBeLessThan(60);
    expect(green).toBeGreaterThan(red);
    expect(blue).toBeLessThan(80);
  });

  it("gets a Generated cover when its first Page can't be drawn", async () => {
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
    const library = await freshLibrary();

    const book = await importOne(library, await fixture("text-with-outline.pdf"));

    expect(book.cover).toMatchObject({ kind: "generated" });
    expect(await library.cover(book.id)).toBeNull();
  });

  it("goes on in a hidden tab, where the browser paints no frames", async () => {
    vi.spyOn(window, "requestAnimationFrame").mockReturnValue(0);
    const library = await freshLibrary();

    const book = await importOne(library, await fixture("text-with-outline.pdf"));

    expect(book.cover).toEqual({ kind: "image" });
  });

  it("reports how far through its Pages it has read", async () => {
    const library = await freshLibrary();
    const fractions: number[] = [];
    library.onImportsChange(([item]) => {
      if (item?.status === "reading") fractions.push(item.fraction);
    });

    await importOne(library, await fixture("text-with-outline.pdf"));

    expect(fractions.length).toBeGreaterThan(2);
    expect(fractions).toEqual([...fractions].sort((a, b) => a - b));
    expect(fractions.at(-1)).toBe(1);
  });

  it.each([
    ["mostly-scanned.pdf", "scanned"],
    ["locked.pdf", "locked"],
  ] as const)("fails for %s: %s", async (name, reason) => {
    const library = await freshLibrary();

    expect(await library.import([await fixture(name)])).toEqual([
      { file: name, status: "failed", reason },
    ]);
    expect(await library.books()).toEqual([]);
  });

  it("fails as damaged for a PDF that can't be read, and goes on with the queue", async () => {
    const library = await freshLibrary();
    const broken = new File(["%PDF-1.7\nnothing a PDF needs"], "broken.pdf");

    const outcomes = await library.import([broken, await fixture("text-without-outline.pdf")]);

    expect(outcomes).toMatchObject([
      { file: "broken.pdf", status: "failed", reason: "damaged" },
      { status: "added" },
    ]);
  });

  it("fails as locked for a PDF under a store's DRM", async () => {
    const library = await freshLibrary();
    // The same length, so every offset in the file still holds.
    const drm = await withBytes({ name: "locked.pdf", from: "/Standard", to: "/StoreDRM" });

    expect(await library.import([drm])).toMatchObject([{ status: "failed", reason: "locked" }]);
  });

  it("accepts a PDF with one broken Page, taking it for one without text", async () => {
    const library = await freshLibrary();

    const book = await importOne(library, pdfMissingPage(2));

    expect(book).toMatchObject({ kind: "pdf", pageCount: 4 });
  });

  it("fails as damaged for a PDF whose page list is broken, rather than cutting it short", async () => {
    const library = await freshLibrary();
    const broken = await withBytes({
      name: "text-with-outline.pdf",
      from: "/Kids [ 7 0 R 10 0 R",
      to: "/Kids [ 7 0 R 99 0 R",
    });

    expect(await library.import([broken])).toMatchObject([{ status: "failed", reason: "damaged" }]);
  });

  it("fails without blaming the file when the worker doesn't load, and works the next time", async () => {
    const library = await freshLibrary();
    const file = await fixture("text-without-outline.pdf");
    nextWorkerFrom("/no-such-worker.mjs");

    expect(await library.import([file])).toMatchObject([
      { status: "failed", reason: "engine-not-loaded" },
    ]);

    expect(await importOne(library, file)).toMatchObject({ kind: "pdf" });
  });

  it("fails without blaming the file when a character map doesn't load", async () => {
    const library = await freshLibrary();
    const file = await fixture("synthetic/japanese.pdf");
    const realFetch = window.fetch.bind(window);
    vi.spyOn(window, "fetch").mockImplementation((input, init) =>
      String(input instanceof Request ? input.url : input).includes(".bcmap")
        ? Promise.resolve(new Response(null, { status: 404 }))
        : realFetch(input, init),
    );

    expect(await library.import([file])).toMatchObject([
      { status: "failed", reason: "engine-not-loaded" },
    ]);
  });

  it("gives up on a worker that stops answering, and goes on with the queue", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const library = await freshLibrary();
    nextWorkerFrom(URL.createObjectURL(new Blob([""], { type: "text/javascript" })));

    const outcomes = library.import([
      await fixture("text-with-outline.pdf"),
      buildEpub({ chapters: [{ title: "One", body: "<p>Text</p>" }] }),
    ]);
    await vi.waitFor(() => expect(window.Worker).toHaveBeenCalled());
    await vi.advanceTimersByTimeAsync(60_000);
    vi.useRealTimers();

    expect(await outcomes).toMatchObject([
      { status: "failed", reason: "unexpected" },
      { status: "added" },
    ]);
  });

  it("fails as a duplicate for a PDF already in the library, whatever its name", async () => {
    const library = await freshLibrary();
    const file = await fixture("text-without-outline.pdf");
    await importOne(library, file);

    expect(await library.import([new File([file], "copy.pdf")])).toEqual([
      { file: "copy.pdf", status: "failed", reason: "duplicate" },
    ]);
  });

  it("goes by the file's bytes, not its name", async () => {
    const library = await freshLibrary();
    const pdf = new File([await fixture("text-with-outline.pdf")], "really-a-pdf.epub");
    const epub = new File(
      [buildEpub({ title: "Really an EPUB", chapters: [{ title: "One", body: "<p>Text</p>" }] })],
      "really-an-epub.pdf",
    );

    expect(await library.import([pdf, epub])).toMatchObject([
      { status: "added", book: { kind: "pdf" } },
      { status: "added", book: { kind: "epub" } },
    ]);
  });
});

describe("A PDF Book in the library", () => {
  it("comes back with its Favorite and cover when Removed and imported again", async () => {
    const library = await freshLibrary();
    const file = await fixture("text-with-outline.pdf");
    const book = await importOne(library, file);
    await library.setFavorite({ bookId: book.id, favorite: true });
    await library.remove(book.id);
    expect(await library.books()).toEqual([]);
    expect(await library.cover(book.id)).toBeNull();

    const back = await importOne(library, file);

    expect(back).toEqual({ ...book, favorite: true });
    expect(await library.cover(book.id)).not.toBeNull();
    expect(await library.chapters(book.id)).toHaveLength(6);
  });
});

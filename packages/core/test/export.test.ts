import { isRangeCfi, type RangeCfi } from "@margin/epub";
import { describe, expect, it } from "vitest";
import type { Highlight, Library, NewHighlight } from "../src/index";
import { buildEpub, text } from "./epub-builder";
import { fixture } from "./fixtures";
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

/** Page 1. */
const OPENING = rangeAt({ spine: 0, start: 10, end: 60 });
/** Page 2. */
const PAGE_TWO = rangeAt({ spine: 0, start: 1100, end: 1150 });
/** Page 4. */
const CHAPTER_TWO = rangeAt({ spine: 1, start: 5, end: 25 });

/** 3 December 2026 on the Device's clock. */
const TODAY = new Date(2026, 11, 3, 9, 30);

async function addOne(
  library: Library,
  { note, ...highlight }: NewHighlight & { note?: string },
): Promise<Highlight> {
  const added = await library.addHighlight(highlight);
  if (!added) throw new Error("Highlight not made");
  if (note !== undefined) await library.setNote({ highlightId: added.id, note });
  return added;
}

/**
 * Two Books: "Marked", by Ann Author, with Highlights in every colour, made out
 * of text order; and "No Author", without one, whose one Highlight is older.
 */
async function markedLibrary() {
  const library = await freshLibrary();
  const marked = await importOne(
    library,
    buildEpub({ ...TWO_CHAPTERS, title: "Marked", author: "Ann Author" }),
  );
  const unattributed = await importOne(library, buildEpub({ ...TWO_CHAPTERS, title: "No Author" }));
  await addOne(library, {
    bookId: unattributed.id,
    kind: "epub",
    cfi: OPENING,
    colour: "PINK",
    text: "1. Not a list",
  });
  await addOne(library, {
    bookId: marked.id,
    kind: "epub",
    cfi: CHAPTER_TWO,
    colour: "PINK",
    text: "# Not a heading",
    note: "- not a list",
  });
  await addOne(library, {
    bookId: marked.id,
    kind: "epub",
    cfi: OPENING,
    colour: "YELLOW",
    text: "It was the best of times.",
    note: "A thought.\n\n    And another, indented.",
  });
  await addOne(library, {
    bookId: marked.id,
    kind: "epub",
    cfi: PAGE_TWO,
    colour: "GREEN",
    text: "First paragraph.\nSecond paragraph.",
  });
  return { library, marked, unattributed };
}

const MARKED = `# Marked

*Ann Author*

> It was the best of times.

A thought.

And another, indented.

Page 1 · Yellow

> First paragraph.
>
> Second paragraph.

Page 2 · Green

> \\# Not a heading

\\- not a list

Page 4 · Pink
`;

const NO_AUTHOR = `# No Author

> 1\\. Not a list

Page 1 · Pink
`;

describe("Export", () => {
  it("writes every Book's Highlights and Notes as Markdown, the Book with the latest Highlight first", async () => {
    const { library } = await markedLibrary();

    expect(await library.exportNotes({ scope: { kind: "all" }, date: TODAY })).toEqual({
      filename: "margin-notes-2026-12-03.md",
      markdown: `${MARKED}\n${NO_AUTHOR}`,
      highlightCount: 4,
    });
  });

  it("writes one Book's Highlights and Notes, named after the Book", async () => {
    const { library, marked, unattributed } = await markedLibrary();

    expect(
      await library.exportNotes({ scope: { kind: "book", bookId: marked.id }, date: TODAY }),
    ).toEqual({ filename: "Marked-notes-2026-12-03.md", markdown: MARKED, highlightCount: 3 });
    expect(
      await library.exportNotes({ scope: { kind: "book", bookId: unattributed.id }, date: TODAY }),
    ).toEqual({
      filename: "No Author-notes-2026-12-03.md",
      markdown: NO_AUTHOR,
      highlightCount: 1,
    });
  });

  it("includes a Removed Book's Highlights", async () => {
    const { library, unattributed } = await markedLibrary();

    await library.remove(unattributed.id);

    const all = await library.exportNotes({ scope: { kind: "all" }, date: TODAY });
    expect(all?.markdown).toBe(`${MARKED}\n${NO_AUTHOR}`);
    const one = await library.exportNotes({
      scope: { kind: "book", bookId: unattributed.id },
      date: TODAY,
    });
    expect(one?.markdown).toBe(NO_AUTHOR);
  });

  it("cites a PDF Book's Highlights by Page", async () => {
    const library = await freshLibrary();
    const { id: bookId } = await importOne(library, await fixture("text-without-outline.pdf"));
    await addOne(library, {
      bookId,
      kind: "pdf",
      start: { page: 3, offset: 10 },
      end: { page: 3, offset: 30 },
      colour: "GREEN",
      text: "It was a quiet morning.",
      note: "Before the storm.",
    });

    const exported = await library.exportNotes({ scope: { kind: "all" }, date: TODAY });

    expect(exported?.markdown).toContain(
      "\n> It was a quiet morning.\n\nBefore the storm.\n\nPage 3 · Green\n",
    );
  });

  it("escapes markup in the title, author, quotes and Notes, and keeps title and author on one line", async () => {
    const library = await freshLibrary();
    const book = await importOne(
      library,
      buildEpub({
        ...TWO_CHAPTERS,
        title: "Rock\n\n## &lt;img src=x onerror=alert(1)&gt; Roll",
        author: "*Star*  &amp;\n [Band](https://example.com)",
      }),
    );
    await addOne(library, {
      bookId: book.id,
      kind: "epub",
      cfi: OPENING,
      colour: "YELLOW",
      text: "See [this](javascript:alert(1)) and <b>bold</b>, a_b *c* `d` ~e~ | f \\ &amp; g\n> not a quote",
      note: "<script>alert(1)</script> *mine*\n***\n=== under",
    });

    const exported = await library.exportNotes({ scope: { kind: "all" }, date: TODAY });

    expect(exported?.markdown).toBe(`# Rock ## \\<img src=x onerror=alert(1)\\> Roll

*\\*Star\\* \\& \\[Band\\](https://example.com)*

> See \\[this\\](javascript:alert(1)) and \\<b\\>bold\\</b\\>, a\\_b \\*c\\* \\\`d\\\` \\~e\\~ \\| f \\\\ \\&amp; g
>
> \\> not a quote

\\<script\\>alert(1)\\</script\\> \\*mine\\*

\\*\\*\\*

\\=== under

Page 1 · Yellow
`);
  });

  it("makes a Book's title safe for a filename, and dates it by the Device's local date", async () => {
    const library = await freshLibrary();
    const book = await importOne(
      library,
      buildEpub({ ...TWO_CHAPTERS, title: 'AC/DC: "Live" at the *Hall*? | yes\\no' }),
    );
    await addOne(library, {
      bookId: book.id,
      kind: "epub",
      cfi: OPENING,
      colour: "GREEN",
      text: "loud",
    });

    const exported = await library.exportNotes({
      scope: { kind: "book", bookId: book.id },
      date: new Date(2027, 0, 5, 23, 59),
    });

    expect(exported?.filename).toBe("AC-DC- -Live- at the -Hall-- - yes-no-notes-2027-01-05.md");
  });

  it("has nothing to export without Highlights", async () => {
    const library = await freshLibrary();
    const book = await importOne(library, buildEpub({ ...TWO_CHAPTERS, title: "Unmarked" }));

    expect(await library.exportNotes({ scope: { kind: "all" }, date: TODAY })).toBeNull();
    expect(
      await library.exportNotes({ scope: { kind: "book", bookId: book.id }, date: TODAY }),
    ).toBeNull();
  });
});

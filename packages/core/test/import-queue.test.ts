import { strToU8, zipSync } from "fflate";
import { describe, expect, it, vi } from "vitest";
import type { Library, QueuedImport } from "../src/index";
import { buildEpub } from "./epub-builder";
import { fixture } from "./fixtures";
import { freshLibrary, importOne } from "./library-helper";

/** Every state the import queue passes through, from a subscription. */
function watchQueue(library: Library): QueuedImport[][] {
  const snapshots: QueuedImport[][] = [];
  library.onImportsChange((queue) => snapshots.push([...queue]));
  return snapshots;
}

/** The states one queued file went through, with repeats of the same state dropped. */
function journey(snapshots: QueuedImport[][], file: string): string[] {
  const steps: string[] = [];
  for (const queue of snapshots) {
    const item = queue.find((entry) => entry.file === file);
    if (!item) continue;
    const step = describeState(item);
    if (steps.at(-1) !== step) steps.push(step);
  }
  return steps;
}

function describeState(item: QueuedImport): string {
  switch (item.status) {
    case "waiting":
      return "waiting";
    case "reading":
      return "reading";
    case "added":
      return "added";
    case "failed":
      return `failed: ${item.reason}`;
    default: {
      const _exhaustive: never = item;
      return _exhaustive;
    }
  }
}

describe("Import queue", () => {
  it("imports a batch one at a time in order, and adds good files even after a failure", async () => {
    const library = await freshLibrary();
    const snapshots = watchQueue(library);
    const files = await Promise.all([
      fixture("h-g-wells_the-time-machine.epub"),
      fixture("synthetic/damaged.epub"),
      fixture("synthetic/no-cover.epub"),
      fixture("synthetic/drm.epub"),
      fixture("synthetic/fixed-layout.epub"),
      fixture("synthetic/not-an-epub.txt"),
      fixture("synthetic/no-cover-renamed-copy.epub"),
    ]);

    const outcomes = await library.import(files);

    expect(outcomes.map((outcome) => [outcome.file, outcome.status])).toEqual([
      ["h-g-wells_the-time-machine.epub", "added"],
      ["damaged.epub", "failed"],
      ["no-cover.epub", "added"],
      ["drm.epub", "failed"],
      ["fixed-layout.epub", "failed"],
      ["not-an-epub.txt", "failed"],
      ["no-cover-renamed-copy.epub", "failed"],
    ]);
    expect(
      Object.fromEntries(files.map((file) => [file.name, journey(snapshots, file.name)])),
    ).toEqual({
      "h-g-wells_the-time-machine.epub": ["waiting", "reading", "added"],
      "damaged.epub": ["waiting", "reading", "failed: damaged"],
      "no-cover.epub": ["waiting", "reading", "added"],
      "drm.epub": ["waiting", "reading", "failed: drm"],
      "fixed-layout.epub": ["waiting", "reading", "failed: fixed-layout"],
      "not-an-epub.txt": ["waiting", "reading", "failed: not-epub"],
      "no-cover-renamed-copy.epub": ["waiting", "reading", "failed: duplicate"],
    });
    // One at a time, in order: everything before the file being read has
    // finished, and everything after it is still waiting.
    for (const queue of snapshots) {
      const reading = queue.findIndex((item) => item.status === "reading");
      if (reading < 0) continue;
      expect(queue.slice(0, reading).every((item) => isFinished(item))).toBe(true);
      expect(queue.slice(reading + 1).every((item) => item.status === "waiting")).toBe(true);
    }
    expect((await library.books()).map((book) => book.title)).toEqual([
      "The Time Machine",
      "A Book Without a Cover",
    ]);
  });

  it("reports how far through its chapters a file is, as a rising share", async () => {
    const library = await freshLibrary();
    const snapshots = watchQueue(library);

    await library.import([await fixture("h-g-wells_the-time-machine.epub")]);

    const fractions = snapshots.flatMap((queue) =>
      queue.flatMap((item) => (item.status === "reading" ? [item.fraction] : [])),
    );
    expect(fractions[0]).toBe(0);
    expect(fractions.at(-1)).toBe(1);
    expect(fractions).toEqual([...fractions].sort((a, b) => a - b));
    expect(fractions.some((fraction) => fraction > 0 && fraction < 1)).toBe(true);
    // Whole percents only, so a long Book doesn't flood subscribers.
    expect(fractions).toEqual(fractions.map((fraction) => Math.round(fraction * 100) / 100));
    expect(new Set(fractions).size).toBe(fractions.length);
  });

  it("shows each Book in the library as soon as its file finishes", async () => {
    const library = await freshLibrary();
    const shelves: Promise<string[]>[] = [];
    library.onImportsChange((queue) => {
      // The first file is added while the second still waits.
      if (queue[0]?.status === "added" && queue[1]?.status === "waiting") {
        shelves.push(library.books().then((books) => books.map((book) => book.title)));
      }
    });

    await library.import([
      await fixture("synthetic/no-cover.epub"),
      await fixture("h-g-wells_the-time-machine.epub"),
    ]);

    expect(shelves).not.toHaveLength(0);
    expect(await shelves[0]).toEqual(["A Book Without a Cover"]);
  });

  it("gives the current queue to a new subscriber at once, and stops after unsubscribing", async () => {
    const library = await freshLibrary();
    await library.import([await fixture("synthetic/damaged.epub")]);
    const seen: string[][] = [];

    const unsubscribe = library.onImportsChange((queue) =>
      seen.push(queue.map((item) => describeState(item))),
    );
    unsubscribe();
    await library.import([await fixture("synthetic/drm.epub")]);

    expect(seen).toEqual([["failed: damaged"]]);
  });

  it("runs files queued while a batch is importing after that batch, one at a time", async () => {
    const library = await freshLibrary();
    const snapshots = watchQueue(library);
    // Loaded first: a slow load would queue the second batch after the first finished, in a fresh list.
    const timeMachine = await fixture("h-g-wells_the-time-machine.epub");
    const noCover = await fixture("synthetic/no-cover.epub");

    const [first, second] = await Promise.all([
      library.import([timeMachine]),
      library.import([noCover]),
    ]);

    expect(first.map((outcome) => outcome.status)).toEqual(["added"]);
    expect(second.map((outcome) => outcome.status)).toEqual(["added"]);
    expect(library.imports().map((item) => item.file)).toEqual([
      "h-g-wells_the-time-machine.epub",
      "no-cover.epub",
    ]);
    for (const queue of snapshots) {
      expect(queue.filter((item) => item.status === "reading").length).toBeLessThanOrEqual(1);
    }
  });

  it("starts a fresh list for a batch queued after the last one finished", async () => {
    const library = await freshLibrary();
    await library.import([await fixture("synthetic/damaged.epub")]);

    await library.import([await fixture("synthetic/no-cover.epub")]);

    expect(library.imports().map((item) => [item.file, item.status])).toEqual([
      ["no-cover.epub", "added"],
    ]);
  });

  it("removes a failed file from the list", async () => {
    const library = await freshLibrary();
    await library.import([
      await fixture("synthetic/no-cover.epub"),
      await fixture("synthetic/drm.epub"),
    ]);
    const failed = library.imports().find((item) => item.status === "failed");

    library.dismissImport(failed?.id ?? "");

    expect(library.imports().map((item) => item.file)).toEqual(["no-cover.epub"]);
  });

  it("keeps a file in the list when asked to remove one that hasn't failed", async () => {
    const library = await freshLibrary();
    await library.import([await fixture("synthetic/no-cover.epub")]);
    const [added] = library.imports();

    library.dismissImport(added?.id ?? "");

    expect(library.imports().map((item) => item.file)).toEqual(["no-cover.epub"]);
  });

  it("fails a file that can't be saved on this Device without stopping the rest", async () => {
    const library = await freshLibrary();
    vi.spyOn(FileSystemFileHandle.prototype, "createWritable").mockRejectedValueOnce(
      new DOMException("No space left", "QuotaExceededError"),
    );

    const outcomes = await library.import([
      await fixture("synthetic/no-cover.epub"),
      await fixture("h-g-wells_the-time-machine.epub"),
    ]);

    expect(outcomes).toMatchObject([
      { file: "no-cover.epub", status: "failed", reason: "unexpected" },
      { file: "h-g-wells_the-time-machine.epub", status: "added" },
    ]);
    expect((await library.books()).map((book) => book.title)).toEqual(["The Time Machine"]);
  });
});

describe("Duplicates and editions", () => {
  it("fails a file whose content hash is already in the library, adding no second Book", async () => {
    const library = await freshLibrary();
    const book = await importOne(library, await fixture("synthetic/no-cover.epub"));

    const outcomes = await library.import([await fixture("synthetic/no-cover-renamed-copy.epub")]);

    expect(outcomes).toEqual([
      { file: "no-cover-renamed-copy.epub", status: "failed", reason: "duplicate" },
    ]);
    expect(await library.books()).toEqual([book]);
  });

  it("imports a different edition of a Book as its own Book", async () => {
    const library = await freshLibrary();

    const outcomes = await library.import([
      await fixture("mary-shelley_frankenstein.epub"),
      await fixture("gutenberg-84_frankenstein.epub"),
    ]);

    expect(outcomes.map((outcome) => outcome.status)).toEqual(["added", "added"]);
    expect((await library.books()).map((book) => book.title)).toEqual([
      "Frankenstein",
      "Frankenstein; or, The modern Prometheus",
    ]);
  });
});

describe("Files Margin can't open", () => {
  it("fails a fixed-layout EPUB marked through Apple's display options", async () => {
    const library = await freshLibrary();

    const outcomes = await library.import([
      buildEpub({
        filename: "comic.epub",
        chapters: [{ title: "One", body: "<p>Panel one.</p>" }],
        extraFiles: {
          "META-INF/com.apple.ibooks.display-options.xml": `<?xml version="1.0"?><display_options><platform name="*"><option name="fixed-layout">true</option></platform></display_options>`,
        },
      }),
    ]);

    expect(outcomes).toEqual([{ file: "comic.epub", status: "failed", reason: "fixed-layout" }]);
  });

  it("opens an EPUB whose only encryption is font obfuscation, which isn't DRM", async () => {
    const library = await freshLibrary();

    const outcomes = await library.import([
      buildEpub({
        filename: "fonts.epub",
        chapters: [{ title: "One", body: "<p>Hi</p>" }],
        extraFiles: {
          "META-INF/encryption.xml": `<?xml version="1.0"?><encryption xmlns="urn:oasis:names:tc:opendocument:xmlns:container" xmlns:enc="http://www.w3.org/2001/04/xmlenc#"><enc:EncryptedData><enc:EncryptionMethod Algorithm="http://www.idpf.org/2008/embedding"/><enc:CipherData><enc:CipherReference URI="OEBPS/font.otf"/></enc:CipherData></enc:EncryptedData></encryption>`,
          "OEBPS/font.otf": "not really a font",
        },
      }),
    ]);

    expect(outcomes.map((outcome) => outcome.status)).toEqual(["added"]);
  });

  it("fails a zip file that isn't an EPUB as not an EPUB", async () => {
    const library = await freshLibrary();
    const zip = zipSync({ "word/document.xml": strToU8("<document/>") });

    const outcomes = await library.import([new File([new Uint8Array(zip)], "letter.epub")]);

    expect(outcomes).toEqual([{ file: "letter.epub", status: "failed", reason: "not-epub" }]);
  });
});

function isFinished(item: QueuedImport): boolean {
  return item.status === "added" || item.status === "failed";
}

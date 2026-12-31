import { isRangeCfi } from "@margin/epub";
import { Dexie } from "dexie";
import { afterEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import {
  API_BASE_PATH,
  AUTH_PATHS,
  ContentHash,
  PullResponse,
  SessionResponse,
  SYNC_PATH,
  type PushRequest,
} from "../../src/api";
import {
  browseShelf,
  shelfCounts,
  type Book,
  type Library,
  type SyncedChange,
} from "../../src/index";
import { buildEpub, cfiAt, text } from "../epub-builder";
import { fixture } from "../fixtures";
import { freshLibrary, importOne, openOne } from "../library-helper";
import { freshDevice, type TestDevice } from "../support/devices";
import { holdNextAnswer } from "../support/hold-answer";
import { lastSignInToken, newAddress, signIn } from "../support/sign-in";

const BOOK = {
  title: "Three Chapters",
  chapters: [
    { title: "One", body: `<p>${text(3 * 1024)}</p>` },
    { title: "Two", body: `<p>${text(2 * 1024)}</p>` },
    { title: "Three", body: `<p>${text(1024 + 100)}</p>` },
  ],
};

const PASSAGE = (() => {
  const cfi = "epubcfi(/6/2!/4/2,/1:10,/1:60)";
  if (!isRangeCfi(cfi)) throw new Error(`Not a range CFI: ${cfi}`);
  return cfi;
})();

/** A passage in chapter Two, starting on Page 5 (chapter One fills Pages 1–3). */
const LATER_PASSAGE = (() => {
  const cfi = "epubcfi(/6/4!/4/2,/1:1500,/1:1540)";
  if (!isRangeCfi(cfi)) throw new Error(`Not a range CFI: ${cfi}`);
  return cfi;
})();

const MINUTE = 60 * 1000;

afterEach(() => {
  vi.useRealTimers();
});

/** Two Devices signed in to one Account, each having synced once. */
async function twoDevices(): Promise<[TestDevice, TestDevice]> {
  const email = newAddress();
  const laptop = await freshDevice();
  const phone = await freshDevice();
  await signIn(laptop.library, email);
  await signIn(phone.library, email);
  await syncAll(laptop, phone);
  return [laptop, phone];
}

/** Sync each Device in turn, then the first again, so each has every other's changes. */
async function syncAll(...devices: TestDevice[]): Promise<void> {
  for (const { library } of [...devices, ...devices.slice(0, 1)]) {
    expect(await library.syncNow()).toEqual({ status: "synced" });
  }
}

/**
 * Import a file on the laptop, then on the phone. The laptop's Book is sent
 * first: when the phone's gets there before it, the laptop's takes that id.
 */
async function importOnBoth({
  laptop,
  phone,
  file,
}: {
  laptop: TestDevice;
  phone: TestDevice;
  file: File;
}): Promise<Book> {
  const book = await importOne(laptop.library, file);
  expect(await laptop.library.syncNow()).toEqual({ status: "synced" });
  await importOne(phone.library, file);
  return book;
}

/** The CFI a Book opens at on a Device. */
async function openedAt(library: Library, bookId: string): Promise<string | null> {
  return (await openOne(library, bookId)).position;
}

/** The only Book on a Device. */
async function onlyBook(library: Library) {
  const [book, ...others] = await library.books();
  if (!book || others.length > 0) throw new Error("Not one Book");
  return book;
}

/** Every change Sync tells subscribers of a Library about, from now on. */
function syncedChanges(library: Library): SyncedChange[] {
  const changes: SyncedChange[] = [];
  library.onSyncedChanges((more) => changes.push(...more));
  return changes;
}

/** Start the next millisecond, so two positions recorded one after the other aren't a tie. */
async function nextMillisecond(): Promise<void> {
  const now = Date.now();
  await vi.waitFor(() => expect(Date.now()).toBeGreaterThan(now));
}

describe("Sync between two Devices on one Account", () => {
  it("opens a Book at the Reading position recorded on the other Device", async () => {
    const [laptop, phone] = await twoDevices();
    const file = await fixture("mary-shelley_frankenstein.epub");
    const onLaptop = await importOnBoth({ laptop, phone, file });
    await syncAll(laptop, phone);
    const onPhone = await onlyBook(phone.library);
    const { chapters } = await openOne(laptop.library, onLaptop.id);
    const cfi = chapters[3]?.start ?? "";

    await laptop.library.recordPosition({
      bookId: onLaptop.id,
      kind: "epub",
      cfi,
      cause: "page-turn",
    });
    await syncAll(laptop, phone);

    expect(onPhone.id).toBe(onLaptop.id);
    expect(await openedAt(phone.library, onLaptop.id)).toBe(cfi);
    expect((await onlyBook(phone.library)).progress).toEqual(
      (await onlyBook(laptop.library)).progress,
    );
  });

  it("brings a Reading position over on its own, and says so", async () => {
    const [laptop, phone] = await twoDevices();
    const file = buildEpub(BOOK);
    const book = await importOnBoth({ laptop, phone, file });
    await syncAll(laptop, phone);
    const changes = syncedChanges(phone.library);
    const cfi = cfiAt({ spine: 1, offset: 1500 });

    // Neither Device is asked to sync: a change is sent within a second, and
    // a visible tab asks for changes every 5 seconds.
    await laptop.library.recordPosition({ bookId: book.id, kind: "epub", cfi, cause: "page-turn" });

    await vi.waitFor(
      () =>
        expect(changes).toContainEqual({
          kind: "reading-position",
          bookId: book.id,
          location: { kind: "epub", cfi },
        }),
      // Within 10 s (the web app's tests hold it to that); more here, where
      // the whole suite shares the machine.
      { timeout: 15_000, interval: 200 },
    );
    expect(await openedAt(phone.library, book.id)).toBe(cfi);
  }, 30_000);

  it("keeps the newest Reading position, whichever Device sends it first", async () => {
    const [laptop, phone] = await twoDevices();
    const file = buildEpub(BOOK);
    const book = await importOnBoth({ laptop, phone, file });
    await syncAll(laptop, phone);
    const older = cfiAt({ spine: 0, offset: 2000 });
    const newer = cfiAt({ spine: 2, offset: 100 });

    // The laptop reads first, offline; the phone reads later and sends first.
    await laptop.goOffline();
    await laptop.library.recordPosition({
      bookId: book.id,
      kind: "epub",
      cfi: older,
      cause: "page-turn",
    });
    expect(await laptop.library.syncNow()).toEqual({ status: "offline" });
    await nextMillisecond();
    await phone.library.recordPosition({
      bookId: book.id,
      kind: "epub",
      cfi: newer,
      cause: "page-turn",
    });
    expect(await phone.library.syncNow()).toEqual({ status: "synced" });
    await laptop.goOnline();
    await syncAll(laptop, phone);

    expect(await openedAt(laptop.library, book.id)).toBe(newer);
    expect(await openedAt(phone.library, book.id)).toBe(newer);
  });

  it("settles Reading positions recorded in the same millisecond the same way, whichever is sent first", async () => {
    const [laptop, phone] = await twoDevices();
    const first = buildEpub(BOOK);
    const second = buildEpub({ ...BOOK, title: "Three More Chapters" });
    const books = [
      await importOnBoth({ laptop, phone, file: first }),
      await importOnBoth({ laptop, phone, file: second }),
    ];
    await syncAll(laptop, phone);
    const fromLaptop = cfiAt({ spine: 0, offset: 2000 });
    const fromPhone = cfiAt({ spine: 2, offset: 100 });

    // Each Book read on both Devices in one millisecond, offline; the first
    // Book's positions are sent laptop first, the second's phone first.
    for (const [book, order] of [
      [books[0], [laptop, phone]],
      [books[1], [phone, laptop]],
    ] as const) {
      if (!book) throw new Error("No Book");
      await Promise.all([laptop.goOffline(), phone.goOffline()]);
      vi.useFakeTimers({ toFake: ["Date"] });
      vi.setSystemTime(Date.now() + 1000);
      await laptop.library.recordPosition({
        bookId: book.id,
        kind: "epub",
        cfi: fromLaptop,
        cause: "page-turn",
      });
      await phone.library.recordPosition({
        bookId: book.id,
        kind: "epub",
        cfi: fromPhone,
        cause: "page-turn",
      });
      vi.useRealTimers();
      for (const device of order) {
        await device.goOnline();
        expect(await device.library.syncNow()).toEqual({ status: "synced" });
      }
    }
    await syncAll(laptop, phone);

    const [one, two] = books.map((book) => book?.id ?? "");
    const winner = await openedAt(laptop.library, one ?? "");
    expect([fromLaptop, fromPhone]).toContain(winner);
    expect(await openedAt(laptop.library, two ?? "")).toBe(winner);
    expect(await openedAt(phone.library, one ?? "")).toBe(winner);
    expect(await openedAt(phone.library, two ?? "")).toBe(winner);
  });

  it("refreshes a session that ran out while offline before sending", async () => {
    const [laptop, phone] = await twoDevices();
    const file = buildEpub(BOOK);
    const book = await importOnBoth({ laptop, phone, file });
    await syncAll(laptop, phone);
    const cfi = cfiAt({ spine: 1, offset: 1500 });
    await laptop.goOffline();
    // Offline for longer than an access token lasts.
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(Date.now() + 20 * MINUTE);
    await laptop.library.recordPosition({ bookId: book.id, kind: "epub", cfi, cause: "page-turn" });
    const requests = vi.spyOn(window, "fetch");

    await laptop.goOnline();
    expect(await laptop.library.syncNow()).toEqual({ status: "synced" });

    const paths = requests.mock.calls.map(
      ([input]) => new URL(input instanceof Request ? input.url : input, location.href).pathname,
    );
    const toApi = paths.filter((path) => path.startsWith(laptop.apiBase));
    expect(toApi[0]).toMatch(/\/auth\/refresh$/);
    expect(toApi).toContainEqual(expect.stringMatching(/\/sync$/));
    vi.useRealTimers();
    expect(await phone.library.syncNow()).toEqual({ status: "synced" });
    expect(await openedAt(phone.library, book.id)).toBe(cfi);
  });

  it("sends a Reading position recorded offline once the network is back", async () => {
    const [laptop, phone] = await twoDevices();
    const file = buildEpub(BOOK);
    const book = await importOnBoth({ laptop, phone, file });
    await syncAll(laptop, phone);
    const cfi = cfiAt({ spine: 1, offset: 1500 });

    await laptop.goOffline();
    await laptop.library.recordPosition({ bookId: book.id, kind: "epub", cfi, cause: "page-turn" });
    expect(await laptop.library.syncNow()).toEqual({ status: "offline" });
    await laptop.goOnline();

    // Nothing asks the laptop to sync: the network coming back does.
    await vi.waitFor(
      async () => {
        await phone.library.syncNow();
        expect(await openedAt(phone.library, book.id)).toBe(cfi);
      },
      { timeout: 5_000, interval: 250 },
    );
  });

  it("makes a Book imported on one Device known on the other, Not on this Device until its file is imported there", async () => {
    const [laptop, phone] = await twoDevices();
    const file = buildEpub(BOOK);
    const book = await importOne(laptop.library, file);
    const cfi = cfiAt({ spine: 1, offset: 1500 });
    await laptop.library.recordPosition({ bookId: book.id, kind: "epub", cfi, cause: "page-turn" });
    const changes = syncedChanges(phone.library);

    await syncAll(laptop, phone);

    expect(changes).toContainEqual({ kind: "book-added", bookId: book.id });
    expect(await phone.library.books()).toEqual([]);
    const imported = await importOne(phone.library, file);
    expect(imported.id).toBe(book.id);
    expect(await openedAt(phone.library, book.id)).toBe(cfi);
  });
});

describe("Signing in on Devices that already have libraries", () => {
  it("merges them without asking: a file imported on both becomes one Book, keeping everything on each", async () => {
    const email = newAddress();
    const laptop = await freshDevice();
    const phone = await freshDevice();
    const file = buildEpub(BOOK);
    const onLaptop = await importOne(laptop.library, file);
    const laptopHighlight = await laptop.library.addHighlight({
      bookId: onLaptop.id,
      kind: "epub",
      cfi: PASSAGE,
      colour: "YELLOW",
      text: "aaaa",
    });
    const onPhone = await importOne(phone.library, file);
    const phoneBookmark = await phone.library.addBookmark({
      bookId: onPhone.id,
      kind: "epub",
      cfi: cfiAt({ spine: 1, offset: 100 }),
      text: "aaaa",
    });
    const phoneHighlight = await phone.library.addHighlight({
      bookId: onPhone.id,
      kind: "epub",
      cfi: PASSAGE,
      colour: "PINK",
      text: "aaaa",
    });
    await nextMillisecond();
    const cfi = cfiAt({ spine: 2, offset: 100 });
    await phone.library.recordPosition({
      bookId: onPhone.id,
      kind: "epub",
      cfi,
      cause: "page-turn",
    });
    const changes = syncedChanges(phone.library);

    await signIn(laptop.library, email);
    expect(await laptop.library.syncNow()).toEqual({ status: "synced" });
    await signIn(phone.library, email);
    await syncAll(phone, laptop);

    expect(onPhone.id).not.toBe(onLaptop.id);
    expect(changes).toContainEqual({ kind: "book-id-changed", from: onPhone.id, to: onLaptop.id });
    expect((await onlyBook(phone.library)).id).toBe(onLaptop.id);
    for (const library of [laptop.library, phone.library]) {
      expect(await library.bookmarks(onLaptop.id)).toEqual([
        { ...phoneBookmark, bookId: onLaptop.id },
      ]);
      expect(await library.highlights(onLaptop.id)).toEqual([
        laptopHighlight,
        { ...phoneHighlight, bookId: onLaptop.id },
      ]);
    }
    expect(await openedAt(phone.library, onLaptop.id)).toBe(cfi);
    expect(await openedAt(laptop.library, onLaptop.id)).toBe(cfi);
  });

  it("keeps every Book on a Device that signs in, and sends each of them", async () => {
    const email = newAddress();
    const laptop = await freshDevice();
    const phone = await freshDevice();
    const kept = await importOne(laptop.library, buildEpub(BOOK));
    const other = await importOne(laptop.library, buildEpub({ ...BOOK, title: "Another Book" }));
    const changes = syncedChanges(phone.library);

    await signIn(laptop.library, email);
    await signIn(phone.library, email);
    await syncAll(laptop, phone);

    expect(await laptop.library.books()).toEqual([kept, other]);
    expect(changes).toEqual(
      expect.arrayContaining([
        { kind: "book-added", bookId: kept.id },
        { kind: "book-added", bookId: other.id },
      ]),
    );
  });
});

describe("Signing in to another Account", () => {
  it("sends only what was made on this Device, not what came from the first Account", async () => {
    const first = newAddress();
    const laptop = await freshDevice();
    const phone = await freshDevice();
    const tablet = await freshDevice();
    await signIn(laptop.library, first);
    const theirs = await importOne(laptop.library, buildEpub(BOOK));
    await laptop.library.recordPosition({
      bookId: theirs.id,
      kind: "epub",
      cfi: cfiAt({ spine: 1, offset: 100 }),
      cause: "page-turn",
    });
    const theirHighlight = await laptop.library.addHighlight({
      bookId: theirs.id,
      kind: "epub",
      cfi: PASSAGE,
      colour: "GREEN",
      text: "aaaa",
    });
    const theirBookmark = await laptop.library.addBookmark({
      bookId: theirs.id,
      kind: "epub",
      cfi: cfiAt({ spine: 1, offset: 100 }),
      text: "aaaa",
    });
    if (!theirHighlight || !theirBookmark) throw new Error("No Highlight or Bookmark");
    await signIn(phone.library, first);
    await syncAll(laptop, phone);
    const mine = await importOne(phone.library, buildEpub({ ...BOOK, title: "The Phone's Own" }));

    const second = newAddress();
    await phone.library.signOut();
    // Changed after signing out: still the first Account's.
    await phone.library.setNote({ highlightId: theirHighlight.id, note: "Edited signed out" });
    await phone.library.removeBookmark(theirBookmark.id);
    await signIn(phone.library, second);
    await signIn(tablet.library, second);
    const changes = syncedChanges(tablet.library);
    await syncAll(phone, tablet);

    expect(changes).toEqual([{ kind: "book-added", bookId: mine.id }]);
  });

  it("keeps the first Account's Highlights and Bookmarks here, in an EPUB and a PDF, and sends none", async () => {
    const first = newAddress();
    const laptop = await freshDevice();
    const phone = await freshDevice();
    const tablet = await freshDevice();
    await signIn(laptop.library, first);
    const epub = await importOne(laptop.library, buildEpub(BOOK));
    const pdf = await importOne(laptop.library, await fixture("text-with-outline.pdf"));
    const colour = "GREEN";
    const inPdf = { bookId: pdf.id, kind: "pdf", text: "Letter 2" } as const;
    const inEpub = { bookId: epub.id, kind: "epub", text: "aaaa" } as const;
    const epubHighlight = await laptop.library.addHighlight({ ...inEpub, cfi: PASSAGE, colour });
    const epubBookmark = await laptop.library.addBookmark({
      ...inEpub,
      cfi: cfiAt({ spine: 1, offset: 100 }),
    });
    const pdfHighlight = await laptop.library.addHighlight({
      ...inPdf,
      start: { page: 5, offset: 0 },
      end: { page: 5, offset: 8 },
      colour,
    });
    const pdfBookmark = await laptop.library.addBookmark({ ...inPdf, page: 5, offset: 0 });
    await signIn(phone.library, first);
    await syncAll(laptop, phone);

    const second = newAddress();
    await phone.library.signOut();
    await signIn(phone.library, second);
    await signIn(tablet.library, second);
    const changes = syncedChanges(tablet.library);
    await syncAll(phone, tablet);

    const highlightsAndBookmarksOf = async (bookId: string) => ({
      highlights: await phone.library.highlights(bookId),
      bookmarks: await phone.library.bookmarks(bookId),
    });
    expect(await highlightsAndBookmarksOf(epub.id)).toEqual({
      highlights: [epubHighlight],
      bookmarks: [epubBookmark],
    });
    expect(await highlightsAndBookmarksOf(pdf.id)).toEqual({
      highlights: [pdfHighlight],
      bookmarks: [pdfBookmark],
    });
    expect(changes).toEqual([]);
  });

  describe.each(["epub", "pdf"] as const)(
    "with Highlights and Bookmarks of the first, in a Book of kind %s",
    (kind) => {
      async function joinedAnother() {
        const first = newAddress();
        const laptop = await freshDevice();
        const phone = await freshDevice();
        await signIn(laptop.library, first);
        const made = await highlightsAndBookmarkIn({ library: laptop.library, kind });
        await signIn(phone.library, first);
        await syncAll(laptop, phone);
        const second = newAddress();
        await phone.library.signOut();
        await signIn(phone.library, second);
        await syncAll(phone);
        return { laptop, phone, first, second, ...made };
      }

      it("sends the Account joined no change to them, and no deletion", async () => {
        const { phone, second, bookId, changed, deleted, bookmark } = await joinedAnother();
        const requests = vi.spyOn(window, "fetch");

        await phone.library.setNote({ highlightId: changed.id, note: "Edited" });
        await phone.library.recolourHighlight({ highlightId: changed.id, colour: "PINK" });
        await phone.library.deleteHighlight(deleted.id);
        await phone.library.removeBookmark(bookmark.id);
        expect(await phone.library.pendingChanges()).toEqual([]);
        await syncAll(phone);

        const pushes = requests.mock.calls.filter(
          ([url, init]) => url === `${phone.apiBase}${SYNC_PATH}` && init?.method === "POST",
        );
        expect(pushes).toEqual([]);
        expect(await phone.library.highlights(bookId)).toMatchObject([
          { id: changed.id, note: "Edited", colour: "PINK" },
        ]);
        expect(await phone.library.bookmarks(bookId)).toEqual([]);
        const tablet = await freshDevice();
        const changes = syncedChanges(tablet.library);
        await signIn(tablet.library, second);
        await syncAll(tablet);
        expect(changes).toEqual([]);
      });

      it("keeps changes made on the Account joined here, once back on the first", async () => {
        const { laptop, phone, first, bookId, changed, deleted, bookmark } = await joinedAnother();
        await phone.library.setNote({ highlightId: changed.id, note: "Edited" });
        await phone.library.deleteHighlight(deleted.id);
        await phone.library.removeBookmark(bookmark.id);
        await phone.library.signOut();
        await signIn(phone.library, first);
        await syncAll(phone, laptop);

        expect(await phone.library.highlights(bookId)).toMatchObject([
          { id: changed.id, note: "Edited" },
        ]);
        expect(await phone.library.bookmarks(bookId)).toEqual([]);
        expect(await laptop.library.highlights(bookId)).toEqual([changed, deleted]);
        expect(await laptop.library.bookmarks(bookId)).toEqual([bookmark]);
      });

      it("syncs changes to them again once back on the first Account", async () => {
        const { laptop, phone, first, bookId, changed, deleted, bookmark } = await joinedAnother();
        await phone.library.signOut();
        await signIn(phone.library, first);
        await syncAll(phone);

        await phone.library.setNote({ highlightId: changed.id, note: "Edited" });
        await phone.library.recolourHighlight({ highlightId: changed.id, colour: "PINK" });
        await phone.library.deleteHighlight(deleted.id);
        await phone.library.removeBookmark(bookmark.id);
        await syncAll(phone, laptop);

        expect(await laptop.library.highlights(bookId)).toMatchObject([
          { id: changed.id, note: "Edited", colour: "PINK" },
        ]);
        expect(await laptop.library.bookmarks(bookId)).toEqual([]);
      });
    },
  );

  it("while a push is on its way sends the Account joined nothing of the first's", async () => {
    const first = newAddress();
    const laptop = await freshDevice();
    const phone = await freshDevice();
    const tablet = await freshDevice();
    await signIn(laptop.library, first);
    const book = await importOne(laptop.library, buildEpub(BOOK));
    const inBook = { bookId: book.id, kind: "epub", colour: "GREEN", text: "aaaa" } as const;
    const sent = await laptop.library.addHighlight({ ...inBook, cfi: PASSAGE });
    const waiting = await laptop.library.addHighlight({ ...inBook, cfi: LATER_PASSAGE });
    if (!sent || !waiting) throw new Error("No Highlight");
    await signIn(phone.library, first);
    await syncAll(laptop, phone);
    const push = holdNextAnswer({ device: phone });

    await phone.library.setNote({ highlightId: sent.id, note: "On its way" });
    await push.held;
    await phone.library.setNote({ highlightId: waiting.id, note: "Waiting" });
    const second = newAddress();
    await phone.library.signOut();
    await signIn(phone.library, second);
    push.release();
    await phone.library.syncNow();
    await signIn(tablet.library, second);
    const changes = syncedChanges(tablet.library);
    await syncAll(phone, tablet);

    expect(changes).toEqual([]);
  });

  it("while a push is on its way applies nothing of its answer, and keeps the change waiting", async () => {
    const [laptop, phone] = await twoDevices();
    const file = buildEpub(BOOK);
    await importOne(laptop.library, file);
    expect(await laptop.library.syncNow()).toEqual({ status: "synced" });
    const push = holdNextAnswer({ device: phone });

    // The answer gives this Book the id the first Account keeps it by.
    const book = await importOne(phone.library, file);
    await push.held;
    const waiting = await phone.library.pendingChanges();
    await joinAnotherAccountUnsynced({ device: phone });
    push.release();
    expect(await phone.library.syncNow()).toEqual({ status: "off" });

    expect(await onlyBook(phone.library)).toMatchObject({ id: book.id });
    expect(waiting).not.toEqual([]);
    expect(await phone.library.pendingChanges()).toEqual(waiting);
  });

  const tabs = [
    { tab: "this tab", tabOf: thisTab },
    {
      tab: "another tab",
      tabOf: ({ name, apiBase }: TestDevice) => freshLibrary(name, { apiBase }),
    },
  ];

  it.each(tabs)(
    "in $tab while a push is on its way keeps the change waiting when the API refuses it",
    async ({ tabOf }) => {
      const phone = await freshDevice();
      await signIn(phone.library);
      const book = await importOne(phone.library, buildEpub(BOOK));
      expect(await phone.library.syncNow()).toEqual({ status: "synced" });
      const push = holdNextAnswer({ device: phone, answer: "refusal" });

      await phone.library.setFavorite({ bookId: book.id, favorite: true });
      await push.held;
      const waiting = await phone.library.pendingChanges();
      await joinAnotherAccountUnsynced({ device: phone, tabOf });
      push.release();
      expect(await phone.library.syncNow()).toEqual({ status: "off" });

      expect(waiting).toHaveLength(1);
      expect(await phone.library.pendingChanges()).toEqual(waiting);
    },
  );

  it.each(tabs)(
    "in $tab while a push of several changes is refused sends none of them again",
    async ({ tabOf }) => {
      const phone = await freshDevice();
      const tablet = await freshDevice();
      await signIn(phone.library);
      const book = await importOne(phone.library, buildEpub(BOOK));
      expect(await phone.library.syncNow()).toEqual({ status: "synced" });
      await phone.library.setSyncSwitch(false);
      await phone.library.setFavorite({ bookId: book.id, favorite: true });
      await phone.library.recordPosition({
        bookId: book.id,
        kind: "epub",
        cfi: cfiAt({ spine: 1, offset: 100 }),
        cause: "page-turn",
      });
      const waiting = await phone.library.pendingChanges();
      const push = holdNextAnswer({ device: phone, answer: "refusal" });

      await phone.library.setSyncSwitch(true);
      await push.held;
      const second = await joinAnotherAccountUnsynced({ device: phone, tabOf });
      push.release();
      expect(await phone.library.syncNow()).toEqual({ status: "off" });

      expect(phone.library.account()).toEqual({ status: "signed-in", email: second });
      expect(waiting.length).toBeGreaterThan(1);
      expect(await phone.library.pendingChanges()).toEqual(waiting);
      await signIn(tablet.library, second);
      const changes = syncedChanges(tablet.library);
      await syncAll(tablet);
      expect(changes).toEqual([]);
    },
  );

  it("syncs as the new Device when the answer to its sign-in was lost", async () => {
    const phone = await freshDevice();
    await signIn(phone.library);
    const book = await importOne(phone.library, buildEpub(BOOK));
    expect(await phone.library.syncNow()).toEqual({ status: "synced" });
    const second = newAddress();
    await phone.library.requestSignInLink(second);
    const send = window.fetch.bind(window);
    const requests = vi.spyOn(window, "fetch").mockImplementation(async (input, init) => {
      const response = await send(input, init);
      if (input === `${phone.apiBase}${AUTH_PATHS.verify}`) throw new TypeError("Answer lost");
      return response;
    });
    const signedIn = await phone.library.completeSignIn(await lastSignInToken(second));
    expect(signedIn).toEqual({ status: "failed" });
    requests.mockRestore();

    await phone.library.setFavorite({ bookId: book.id, favorite: true });
    await phone.library.syncNow();

    expect(await phone.library.syncNow()).toEqual({ status: "synced" });
    expect(phone.library.account()).toEqual({ status: "signed-in", email: second });
    expect(await phone.library.pendingChanges()).toEqual([]);
  });

  it("in another tab keeps a change waiting when this tab starts a Sync run as the first Device", async () => {
    const phone = await freshDevice();
    const tablet = await freshDevice();
    const first = await signIn(phone.library);
    expect(await phone.library.syncNow()).toEqual({ status: "synced" });
    const second = newAddress();
    await signIn(tablet.library, second);
    const book = await importOne(tablet.library, buildEpub(BOOK));
    const highlight = await tablet.library.addHighlight({
      bookId: book.id,
      kind: "epub",
      cfi: PASSAGE,
      colour: "GREEN",
      text: "aaaa",
    });
    if (!highlight) throw new Error("No Highlight");
    await syncAll(tablet);
    // Hidden, so no poll tells this tab of the switch before its run starts.
    vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
    const otherTab = await freshLibrary(phone.name, { apiBase: phone.apiBase });
    await otherTab.signOut();
    await signIn(otherTab, second);
    expect(await otherTab.syncNow()).toEqual({ status: "synced" });
    await phone.goOffline();
    await otherTab.setNote({ highlightId: highlight.id, note: "Waiting" });
    const waiting = await otherTab.pendingChanges();
    const syncState = await storedSync(phone);
    expect(phone.library.account()).toEqual({ status: "signed-in", email: first });

    await phone.library.syncNow();

    expect(waiting).toHaveLength(1);
    expect(await otherTab.pendingChanges()).toEqual(waiting);
    expect(await storedSync(phone)).toEqual(syncState);

    await phone.goOnline();
    await phone.library.syncNow();
    expect(await phone.library.syncNow()).toEqual({ status: "synced" });
    expect(phone.library.account()).toEqual({ status: "signed-in", email: second });
    expect(await otherTab.pendingChanges()).toEqual([]);
  });

  it("while a pull is on its way applies nothing of its answer", async () => {
    const [laptop, phone] = await twoDevices();
    const { id: bookId } = await importOnBoth({ laptop, phone, file: buildEpub(BOOK) });
    await syncAll(phone, laptop);
    // Off until the Highlight is sent, so the pull held is the one bringing it.
    await phone.library.setSyncSwitch(false);
    await laptop.library.addHighlight({
      bookId,
      kind: "epub",
      cfi: PASSAGE,
      colour: "GREEN",
      text: "aaaa",
    });
    expect(await laptop.library.syncNow()).toEqual({ status: "synced" });

    const pull = holdNextAnswer({ device: phone, method: "GET" });
    await phone.library.setSyncSwitch(true);
    await pull.held;
    await joinAnotherAccountUnsynced({ device: phone });
    pull.release();
    expect(await phone.library.syncNow()).toEqual({ status: "off" });

    expect(await phone.library.highlights(bookId)).toEqual([]);
  });
});

async function highlightsAndBookmarkIn({
  library,
  kind,
}: {
  library: Library;
  kind: "epub" | "pdf";
}) {
  const file = kind === "epub" ? buildEpub(BOOK) : await fixture("text-with-outline.pdf");
  const { id: bookId } = await importOne(library, file);
  const shared = { bookId, text: "aaaa" };
  const highlight = (at: "first" | "second") => {
    const colour = "GREEN";
    if (kind === "epub") {
      const cfi = at === "first" ? PASSAGE : LATER_PASSAGE;
      return library.addHighlight({ ...shared, kind, cfi, colour });
    }
    const page = at === "first" ? 5 : 6;
    const range = { start: { page, offset: 0 }, end: { page, offset: 8 } };
    return library.addHighlight({ ...shared, kind, ...range, colour });
  };
  const changed = await highlight("first");
  const deleted = await highlight("second");
  const bookmark = await library.addBookmark(
    kind === "epub"
      ? { ...shared, kind, cfi: cfiAt({ spine: 1, offset: 100 }) }
      : { ...shared, kind, page: 5, offset: 0 },
  );
  if (!changed || !deleted || !bookmark) throw new Error("No Highlight or Bookmark");
  return { bookId, changed, deleted, bookmark };
}

async function storedSync({ name }: TestDevice): Promise<unknown> {
  const raw = new Dexie(name);
  await raw.open();
  const stored: unknown = await raw.table("settings").get("sync");
  raw.close();
  return stored;
}

/** The tab of a Device a test already has. */
const thisTab = ({ library }: TestDevice) => Promise.resolve(library);

/**
 * Sign a Device in to another Account, returned, in one of its tabs. Sync
 * goes off first, in every tab, so no run as the new Device follows.
 */
async function joinAnotherAccountUnsynced({
  device,
  tabOf = thisTab,
}: {
  device: TestDevice;
  tabOf?: (device: TestDevice) => Promise<Library>;
}): Promise<string> {
  await device.library.setSyncSwitch(false);
  const tab = await tabOf(device);
  await tab.signOut();
  return signIn(tab);
}

describe("A change the API refuses", () => {
  it("stays on this Device without stopping the changes after it", async () => {
    const [laptop, phone] = await twoDevices();
    const file = buildEpub(BOOK);
    const book = await importOnBoth({ laptop, phone, file });
    const other = await importOne(laptop.library, buildEpub({ ...BOOK, title: "Another Book" }));
    await syncAll(laptop, phone);
    // A record no Library makes, waiting to sync: the other Book's id with
    // another file. The API will never take it.
    const raw = new Dexie(phone.name);
    await raw.open();
    await raw.table("books").update(other.id, { contentHash: "f".repeat(64) });
    await raw.table("outbox").add({ entity: "book", id: other.id, kind: "put", at: Date.now() });
    raw.close();
    const cfi = cfiAt({ spine: 2, offset: 100 });

    await phone.library.recordPosition({ bookId: book.id, kind: "epub", cfi, cause: "page-turn" });

    expect(await phone.library.syncNow()).toEqual({ status: "synced" });
    expect(await phone.library.pendingChanges()).toEqual([]);
    expect(await laptop.library.syncNow()).toEqual({ status: "synced" });
    expect(await openedAt(laptop.library, book.id)).toBe(cfi);
  });
});

describe("Sync now", () => {
  it("is signed out on a Device that isn't signed in", async () => {
    const device = await freshDevice();

    expect(await device.library.syncNow()).toEqual({ status: "signed-out" });
  });

  it("is signed out once the Device signs out, keeping the changes made here", async () => {
    const [laptop] = await twoDevices();

    await laptop.library.signOut();
    const book = await importOne(laptop.library, buildEpub(BOOK));

    expect(await laptop.library.syncNow()).toEqual({ status: "signed-out" });
    expect(await laptop.library.pendingChanges()).toContainEqual(
      expect.objectContaining({ entity: "book", id: book.id }),
    );
  });

  it("is offline when the API can't be reached, keeping the changes made here", async () => {
    const [laptop] = await twoDevices();
    const book = await importOne(laptop.library, buildEpub(BOOK));
    await laptop.goOffline();
    await laptop.library.recordPosition({
      bookId: book.id,
      kind: "epub",
      cfi: cfiAt({ spine: 1, offset: 100 }),
      cause: "page-turn",
    });

    expect(await laptop.library.syncNow()).toEqual({ status: "offline" });
    expect(await laptop.library.pendingChanges()).toContainEqual(
      expect.objectContaining({ entity: "readingPosition", id: book.id }),
    );
  });
});

describe("Favorites and Book status", () => {
  /** Two Devices on one Account, each with the same Book imported and synced. */
  async function sharedBook() {
    const [laptop, phone] = await twoDevices();
    const file = buildEpub(BOOK);
    const book = await importOnBoth({ laptop, phone, file });
    await syncAll(laptop, phone);
    return { laptop, phone, book, file };
  }

  it("keeps a Favorite set on one Device and Finished marked on another, both offline", async () => {
    const { laptop, phone, book } = await sharedBook();
    const changes = syncedChanges(laptop.library);
    await Promise.all([laptop.goOffline(), phone.goOffline()]);

    await laptop.library.setFavorite({ bookId: book.id, favorite: true });
    await nextMillisecond();
    await phone.library.markFinished(book.id);
    await Promise.all([laptop.goOnline(), phone.goOnline()]);
    await syncAll(laptop, phone);

    const onPhone = await onlyBook(phone.library);
    expect(onPhone).toMatchObject({ favorite: true, status: "FINISHED" });
    expect(onPhone.finishedAt).toEqual(expect.any(Number));
    expect(await onlyBook(laptop.library)).toMatchObject({
      favorite: true,
      status: "FINISHED",
      finishedAt: onPhone.finishedAt,
    });
    expect(changes).toContainEqual({ kind: "book-changed", bookId: book.id });
    for (const library of [laptop.library, phone.library]) {
      expect(shelfCounts(await library.books())).toMatchObject({
        reading: 0,
        new: 0,
        finished: 1,
        favorites: 1,
      });
    }
  });

  it("keeps the newer change when both Devices change one field, whichever sends first", async () => {
    const { laptop, phone, book } = await sharedBook();
    await Promise.all([laptop.goOffline(), phone.goOffline()]);

    // The laptop marks it Finished; later the phone reads on, and sends first.
    await laptop.library.markFinished(book.id);
    await nextMillisecond();
    await phone.library.recordPosition({
      bookId: book.id,
      kind: "epub",
      cfi: cfiAt({ spine: 1, offset: 100 }),
      cause: "page-turn",
    });
    await laptop.library.setFavorite({ bookId: book.id, favorite: true });
    await nextMillisecond();
    await phone.library.setFavorite({ bookId: book.id, favorite: true });
    await phone.library.setFavorite({ bookId: book.id, favorite: false });
    await phone.goOnline();
    expect(await phone.library.syncNow()).toEqual({ status: "synced" });
    await laptop.goOnline();
    await syncAll(laptop, phone);

    for (const library of [laptop.library, phone.library]) {
      expect(await onlyBook(library)).toMatchObject({
        status: "READING",
        finishedAt: null,
        favorite: false,
      });
    }
  });

  it("carries the finished time with Finished, and Finished → Reading on further reading", async () => {
    const { laptop, phone, book } = await sharedBook();

    await laptop.library.markFinished(book.id);
    await syncAll(laptop, phone);
    const finished = await onlyBook(laptop.library);

    expect(finished.finishedAt).toEqual(expect.any(Number));
    expect(await onlyBook(phone.library)).toMatchObject({
      status: "FINISHED",
      finishedAt: finished.finishedAt,
    });

    await phone.library.recordPosition({
      bookId: book.id,
      kind: "epub",
      cfi: cfiAt({ spine: 2, offset: 100 }),
      cause: "page-turn",
    });
    await syncAll(phone, laptop);

    expect(await onlyBook(laptop.library)).toMatchObject({ status: "READING", finishedAt: null });
  });

  it("sends a Favorite at once", async () => {
    const { laptop, phone, book } = await sharedBook();
    const changes = syncedChanges(phone.library);

    // Neither Device is asked to sync.
    await laptop.library.setFavorite({ bookId: book.id, favorite: true });

    await vi.waitFor(
      () => expect(changes).toContainEqual({ kind: "book-changed", bookId: book.id }),
      { timeout: 15_000, interval: 200 },
    );
    expect(await onlyBook(phone.library)).toMatchObject({ favorite: true });
  }, 30_000);

  it("come with a Book from another Device when its file is imported here", async () => {
    const [laptop, phone] = await twoDevices();
    const file = buildEpub(BOOK);
    const book = await importOne(laptop.library, file);
    await laptop.library.setFavorite({ bookId: book.id, favorite: true });
    await laptop.library.markFinished(book.id);
    await syncAll(laptop, phone);

    const imported = await importOne(phone.library, file);

    expect(imported).toMatchObject({ id: book.id, favorite: true, status: "FINISHED" });
    expect(imported.finishedAt).toBe((await onlyBook(laptop.library)).finishedAt);
  });

  it("made before signing in merge with the other Device's", async () => {
    const email = newAddress();
    const laptop = await freshDevice();
    const phone = await freshDevice();
    const file = buildEpub(BOOK);
    const onLaptop = await importOne(laptop.library, file);
    const onPhone = await importOne(phone.library, file);
    await laptop.library.setFavorite({ bookId: onLaptop.id, favorite: true });
    await phone.library.markFinished(onPhone.id);

    await signIn(laptop.library, email);
    expect(await laptop.library.syncNow()).toEqual({ status: "synced" });
    await signIn(phone.library, email);
    await syncAll(phone, laptop);

    for (const library of [laptop.library, phone.library]) {
      expect(await onlyBook(library)).toMatchObject({
        id: onLaptop.id,
        favorite: true,
        status: "FINISHED",
      });
    }
  });
});

describe("Importing a Book", () => {
  it("isn't a change to its Favorite or status: Finished on another Device stays", async () => {
    const email = newAddress();
    const laptop = await freshDevice();
    const phone = await freshDevice();
    const file = buildEpub(BOOK);
    await signIn(laptop.library, email);
    const book = await importOne(laptop.library, file);
    await laptop.library.setFavorite({ bookId: book.id, favorite: true });
    await laptop.library.markFinished(book.id);
    expect(await laptop.library.syncNow()).toEqual({ status: "synced" });
    await nextMillisecond();

    // Imported on the phone later, before it signs in.
    await importOne(phone.library, file);
    await signIn(phone.library, email);
    await syncAll(phone, laptop);

    for (const library of [laptop.library, phone.library]) {
      expect(await onlyBook(library)).toMatchObject({ favorite: true, status: "FINISHED" });
    }
  });
});

describe("Where and when a Book was last read", () => {
  it("names the other Device's kind, and lists a Book read only there among the recent ones", async () => {
    const [laptop, phone] = await twoDevices();
    const file = buildEpub(BOOK);
    const book = await importOnBoth({ laptop, phone, file });
    await syncAll(laptop, phone);
    const before = Date.now();

    await laptop.library.recordPosition({
      bookId: book.id,
      kind: "epub",
      cfi: cfiAt({ spine: 1, offset: 100 }),
      cause: "page-turn",
    });
    await syncAll(laptop, phone);

    const [read, ...others] = await phone.library.recent();
    expect(others).toEqual([]);
    // The test browser introduces itself as a computer.
    expect(read?.lastRead?.on).toEqual({ kind: "other-device", deviceKind: "computer" });
    expect(read?.lastRead?.at).toBeGreaterThanOrEqual(before);
    expect((await onlyBook(laptop.library)).lastRead).toEqual({
      at: read?.lastRead?.at,
      on: { kind: "this-device" },
    });
  });

  it("puts the Book read most recently on any Device first", async () => {
    const [laptop, phone] = await twoDevices();
    const second = buildEpub({ ...BOOK, title: "Three More Chapters" });
    const readHere = await importOne(phone.library, buildEpub(BOOK));
    await importOne(phone.library, second);
    await importOne(laptop.library, second);
    await syncAll(phone, laptop);
    // Whichever Device's id the Account kept for the file both imported.
    const readThere = (await phone.library.books()).find(({ id }) => id !== readHere.id);
    if (!readThere) throw new Error("No second Book");
    await openOne(phone.library, readHere.id);
    await phone.library.recordPosition({
      bookId: readHere.id,
      kind: "epub",
      cfi: cfiAt({ spine: 1, offset: 100 }),
      cause: "page-turn",
    });
    await nextMillisecond();

    await laptop.library.recordPosition({
      bookId: readThere.id,
      kind: "epub",
      cfi: cfiAt({ spine: 1, offset: 100 }),
      cause: "page-turn",
    });
    await syncAll(laptop, phone);

    expect((await phone.library.recent()).map(({ id }) => id)).toEqual([readThere.id, readHere.id]);
  });
});

describe("Highlights, Notes and Bookmarks", () => {
  /** Two Devices on one Account, each with the same Book imported and synced. */
  async function sharedBook() {
    const [laptop, phone] = await twoDevices();
    const file = buildEpub(BOOK);
    const book = await importOnBoth({ laptop, phone, file });
    await syncAll(laptop, phone);
    return { laptop, phone, book };
  }

  /** A Highlight with a Note on a Device, synced to the other. */
  async function sharedHighlight() {
    const shared = await sharedBook();
    const made = await shared.laptop.library.addHighlight({
      bookId: shared.book.id,
      kind: "epub",
      cfi: LATER_PASSAGE,
      colour: "GREEN",
      text: "a later passage",
    });
    if (!made) throw new Error("No Highlight");
    await shared.laptop.library.setNote({ highlightId: made.id, note: "Worth keeping" });
    await syncAll(shared.laptop, shared.phone);
    return { ...shared, highlightId: made.id };
  }

  it("shows a Highlight with a Note made on one Device on the other, with its colour, text, Note, Page and chapter, though the Book is Not on this Device", async () => {
    const [laptop, phone] = await twoDevices();
    const file = buildEpub(BOOK);
    const book = await importOne(laptop.library, file);
    const made = await laptop.library.addHighlight({
      bookId: book.id,
      kind: "epub",
      cfi: LATER_PASSAGE,
      colour: "GREEN",
      text: "a later passage",
    });
    if (!made) throw new Error("No Highlight");
    await laptop.library.setNote({ highlightId: made.id, note: "Worth keeping" });

    await syncAll(laptop, phone);

    const [group, ...others] = await phone.library.highlightsByBook();
    expect(others).toEqual([]);
    expect(group).toMatchObject({
      book: { id: book.id, title: "Three Chapters" },
      removed: true,
      highlights: [
        {
          id: made.id,
          colour: "GREEN",
          text: "a later passage",
          note: "Worth keeping",
          place: { page: 5, chapter: 2 },
        },
      ],
    });
    const exported = await phone.library.exportNotes({ scope: { kind: "all" }, date: new Date() });
    expect(exported?.markdown).toContain("Worth keeping\n\nPage 5 · Green");
    await importOne(phone.library, file);
    expect(await phone.library.highlights(book.id)).toEqual(
      await laptop.library.highlights(book.id),
    );
  });

  it("keeps a colour changed on one Device and a Note edited on the other, both offline", async () => {
    const { laptop, phone, book, highlightId } = await sharedHighlight();
    await Promise.all([laptop.goOffline(), phone.goOffline()]);

    await laptop.library.recolourHighlight({ highlightId, colour: "PINK" });
    await phone.library.setNote({ highlightId, note: "Kept, and then some" });
    await Promise.all([laptop.goOnline(), phone.goOnline()]);
    await syncAll(laptop, phone);

    for (const library of [laptop.library, phone.library]) {
      expect(await library.highlights(book.id)).toMatchObject([
        { id: highlightId, colour: "PINK", note: "Kept, and then some" },
      ]);
    }
  });

  it("keeps the later edit of a Note edited on both Devices offline, whichever sends first", async () => {
    const { laptop, phone, book, highlightId } = await sharedHighlight();
    await Promise.all([laptop.goOffline(), phone.goOffline()]);

    await laptop.library.setNote({ highlightId, note: "The laptop's, earlier" });
    await nextMillisecond();
    await phone.library.setNote({ highlightId, note: "The phone's, later" });
    await laptop.goOnline();
    expect(await laptop.library.syncNow()).toEqual({ status: "synced" });
    await phone.goOnline();
    await syncAll(phone, laptop);

    for (const library of [laptop.library, phone.library]) {
      expect(await library.highlights(book.id)).toMatchObject([
        { id: highlightId, note: "The phone's, later" },
      ]);
    }
  });

  it("keeps a Highlight deleted on one Device deleted on both, though the other edited its Note later offline", async () => {
    const { laptop, phone, book, highlightId } = await sharedHighlight();
    await Promise.all([laptop.goOffline(), phone.goOffline()]);

    await laptop.library.deleteHighlight(highlightId);
    await nextMillisecond();
    await phone.library.setNote({ highlightId, note: "Edited after the deletion" });
    await phone.library.recolourHighlight({ highlightId, colour: "YELLOW" });
    await laptop.goOnline();
    expect(await laptop.library.syncNow()).toEqual({ status: "synced" });
    await phone.goOnline();
    await syncAll(phone, laptop);

    for (const library of [laptop.library, phone.library]) {
      expect(await library.highlights(book.id)).toEqual([]);
      expect(await library.highlightsByBook()).toEqual([]);
    }
  });

  it("brings Bookmarks over, and deletes them on both when deleted on either", async () => {
    const { laptop, phone, book } = await sharedBook();
    const kept = await laptop.library.addBookmark({
      bookId: book.id,
      kind: "epub",
      cfi: cfiAt({ spine: 1, offset: 100 }),
      text: "Kept on both",
    });
    const deleted = await laptop.library.addBookmark({
      bookId: book.id,
      kind: "epub",
      cfi: cfiAt({ spine: 2, offset: 100 }),
      text: "Deleted on the phone",
    });
    if (!kept || !deleted) throw new Error("No Bookmark");
    await syncAll(laptop, phone);
    expect(await phone.library.bookmarks(book.id)).toEqual([kept, deleted]);

    await phone.library.removeBookmark(deleted.id);
    await syncAll(phone, laptop);

    for (const library of [laptop.library, phone.library]) {
      expect(await library.bookmarks(book.id)).toEqual([kept]);
    }
  });

  it("sends a Highlight at once, and says so on the other Device", async () => {
    const { laptop, phone, book } = await sharedBook();
    const changes = syncedChanges(phone.library);

    // Neither Device is asked to sync.
    await laptop.library.addHighlight({
      bookId: book.id,
      kind: "epub",
      cfi: PASSAGE,
      colour: "YELLOW",
      text: "aaaa",
    });

    await vi.waitFor(() => expect(changes).toContainEqual({ kind: "highlight", bookId: book.id }), {
      timeout: 15_000,
      interval: 200,
    });
    expect(await phone.library.highlights(book.id)).toMatchObject([{ colour: "YELLOW" }]);
  }, 30_000);

  it("sends a Bookmark at once, and says so on the other Device", async () => {
    const { laptop, phone, book } = await sharedBook();
    const changes = syncedChanges(phone.library);

    await laptop.library.addBookmark({
      bookId: book.id,
      kind: "epub",
      cfi: cfiAt({ spine: 1, offset: 100 }),
      text: "aaaa",
    });

    await vi.waitFor(() => expect(changes).toContainEqual({ kind: "bookmark", bookId: book.id }), {
      timeout: 15_000,
      interval: 200,
    });
  }, 30_000);

  it("made on a Device signed in before they synced are sent once", async () => {
    const { laptop, phone, book } = await sharedBook();
    // A Highlight and a Bookmark made before Highlights and Bookmarks synced,
    // never put in the outbox, on a Device whose Sync state predates them.
    const highlightId = crypto.randomUUID();
    const raw = new Dexie(laptop.name);
    await raw.open();
    await raw.table("highlights").add({
      id: highlightId,
      bookId: book.id,
      cfi: PASSAGE,
      colour: "PINK",
      text: "aaaa",
      note: "From long ago",
      createdAt: Date.now(),
      updatedAt: Date.now(),
      deletedAt: null,
      fieldChanges: {
        colour: { at: Date.now(), madeOn: { kind: "this-device" } },
        note: { at: Date.now(), madeOn: { kind: "this-device" } },
      },
      origin: "made-here",
    });
    const stored: unknown = await raw.table("settings").get("sync");
    const { value: state } = z
      .object({ value: z.object({ deviceId: z.string(), cursor: z.number() }) })
      .parse(stored);
    await raw.table("settings").put({ key: "sync", value: state });
    raw.close();

    await syncAll(laptop, phone);

    expect(await phone.library.highlights(book.id)).toMatchObject([
      { id: highlightId, note: "From long ago" },
    ]);
  });
});

describe("On your other Devices", () => {
  /** Two Devices on one Account, a Book imported only on the laptop, with a Highlight, a Bookmark and a Reading position. */
  async function onLaptopOnly() {
    const [laptop, phone] = await twoDevices();
    const file = buildEpub(BOOK);
    const book = await importOne(laptop.library, file);
    const highlight = await laptop.library.addHighlight({
      bookId: book.id,
      kind: "epub",
      cfi: LATER_PASSAGE,
      colour: "GREEN",
      text: "a later passage",
    });
    const bookmark = await laptop.library.addBookmark({
      bookId: book.id,
      kind: "epub",
      cfi: cfiAt({ spine: 1, offset: 100 }),
      text: "aaaa",
    });
    const cfi = cfiAt({ spine: 1, offset: 1500 });
    await laptop.library.recordPosition({ bookId: book.id, kind: "epub", cfi, cause: "page-turn" });
    await syncAll(laptop, phone);
    return { laptop, phone, file, book, highlight, bookmark, cfi };
  }

  it("lists a Book imported only on another Device, with its Generated cover and progress, and leaves it out of the library", async () => {
    const { laptop, phone, book } = await onLaptopOnly();

    const [listed, ...others] = await phone.library.booksOnOtherDevices();

    expect(others).toEqual([]);
    expect(listed).toMatchObject({
      id: book.id,
      title: "Three Chapters",
      cover: { kind: "generated" },
      progress: (await onlyBook(laptop.library)).progress,
    });
    expect(await phone.library.books()).toEqual([]);
    expect(shelfCounts(await phone.library.books()).all).toBe(0);
    expect(
      browseShelf({ books: await phone.library.books(), filter: "all", search: "Three" }),
    ).toEqual([]);
    expect(await laptop.library.booksOnOtherDevices()).toEqual([]);
  });

  it("lists a Book with a cover image by its Generated cover", async () => {
    const [laptop, phone] = await twoDevices();
    const book = await importOne(laptop.library, await fixture("mary-shelley_frankenstein.epub"));
    await syncAll(laptop, phone);

    expect(book.cover).toEqual({ kind: "image" });
    expect(await phone.library.booksOnOtherDevices()).toMatchObject([
      { id: book.id, cover: { kind: "generated" } },
    ]);
    expect(await phone.library.cover(book.id)).toBeNull();
  });

  it("turns a Book into one here when its file is imported, with its Highlights, Bookmarks and Reading position", async () => {
    const { laptop, phone, file, book, highlight, bookmark, cfi } = await onLaptopOnly();

    const imported = await importOne(phone.library, file);

    expect(imported.id).toBe(book.id);
    expect(await phone.library.booksOnOtherDevices()).toEqual([]);
    expect(await phone.library.books()).toEqual([imported]);
    expect(await phone.library.highlights(book.id)).toEqual([highlight]);
    expect(await phone.library.bookmarks(book.id)).toEqual([bookmark]);
    expect(await openedAt(phone.library, book.id)).toBe(cfi);
    // The laptop hears the phone holds it too: Removed there, it is on the phone.
    await syncAll(phone, laptop);
    await laptop.library.remove(book.id);
    expect(await laptop.library.booksOnOtherDevices()).toMatchObject([{ id: book.id }]);
  });

  it("keeps a different edition of the same title a Book of its own", async () => {
    const { phone, book } = await onLaptopOnly();

    const other = await importOne(
      phone.library,
      buildEpub({ ...BOOK, title: "Three Chapters", chapters: BOOK.chapters.slice(0, 2) }),
    );

    expect(other.id).not.toBe(book.id);
    expect(await phone.library.booksOnOtherDevices()).toMatchObject([{ id: book.id }]);
    expect(await phone.library.highlights(other.id)).toEqual([]);
  });

  it("moves a Book Removed here while another Device holds it there, leaving it on the other Device", async () => {
    const { laptop, phone, file, book, highlight } = await onLaptopOnly();
    await importOne(phone.library, file);
    await syncAll(phone, laptop);

    await phone.library.remove(book.id);
    await syncAll(phone, laptop);

    expect(await phone.library.books()).toEqual([]);
    expect(await phone.library.booksOnOtherDevices()).toMatchObject([{ id: book.id }]);
    expect(await laptop.library.books()).toMatchObject([{ id: book.id }]);
    expect(await laptop.library.booksOnOtherDevices()).toEqual([]);
    expect(await laptop.library.highlights(book.id)).toEqual([highlight]);
  });

  it("leaves out a Book on no Device, keeping its Highlights in Notes", async () => {
    const { laptop, phone, book, highlight } = await onLaptopOnly();
    const changes = syncedChanges(phone.library);

    await laptop.library.remove(book.id);
    await syncAll(laptop, phone);

    expect(changes).toContainEqual({ kind: "book-changed", bookId: book.id });
    for (const library of [laptop.library, phone.library]) {
      expect(await library.books()).toEqual([]);
      expect(await library.booksOnOtherDevices()).toEqual([]);
      expect(await library.highlightsByBook()).toMatchObject([
        { book: { id: book.id }, removed: true, highlights: [{ id: highlight?.id }] },
      ]);
    }
  });

  it("leaves out the Books of a Device once it signs out", async () => {
    const { laptop, phone, book } = await onLaptopOnly();
    expect(await phone.library.booksOnOtherDevices()).toMatchObject([{ id: book.id }]);

    await laptop.library.signOut();
    await syncAll(phone);

    expect(await phone.library.booksOnOtherDevices()).toEqual([]);
  });

  it("lists none on a Device once it signs out", async () => {
    const { phone } = await onLaptopOnly();

    await phone.library.signOut();

    expect(await phone.library.booksOnOtherDevices()).toEqual([]);
  });

  it("leaves out the Books of the Account a Device was signed in to before", async () => {
    const { phone } = await onLaptopOnly();
    await phone.library.signOut();

    await signIn(phone.library);
    await syncAll(phone);

    expect(await phone.library.booksOnOtherDevices()).toEqual([]);
  });

  it("are told, once, of the Books a Device signed in before Books on Devices synced holds", async () => {
    const [laptop, phone] = await twoDevices();
    const book = await importOne(laptop.library, buildEpub(BOOK));
    await laptop.goOffline();
    expect(await laptop.library.syncNow()).toEqual({ status: "offline" });
    // A Sync state from before Books on Devices synced; its outbox already sent.
    const raw = new Dexie(laptop.name);
    await raw.open();
    await raw.table("outbox").clear();
    const stored: unknown = await raw.table("settings").get("sync");
    const { value: state } = z
      .object({ value: z.object({ deviceId: z.string(), cursor: z.number() }) })
      .parse(stored);
    await raw
      .table("settings")
      .put({ key: "sync", value: { ...state, highlightsAndBookmarksSent: true } });
    raw.close();

    await laptop.goOnline();
    await syncAll(laptop, phone);

    expect(await phone.library.booksOnOtherDevices()).toMatchObject([{ id: book.id }]);
    expect(await laptop.library.pendingChanges()).toEqual([]);
  });
});

describe("Reading settings", () => {
  it("bring the theme set on one Device to the other, and leave its text size, line spacing and margins", async () => {
    const [laptop, phone] = await twoDevices();
    const onPhone = await phone.library.readingSettings();

    await laptop.library.saveReadingSettings({
      textSize: 24,
      typeface: "literata",
      theme: "night",
      lineSpacing: "airy",
      margins: "wide",
      pageTurn: "fade",
    });
    await syncAll(laptop, phone);

    expect(await phone.library.readingSettings()).toEqual({ ...onPhone, theme: "night" });
    expect(await laptop.library.readingSettings()).toMatchObject({ textSize: 24, theme: "night" });
  });

  it("keep a theme changed on one Device and a typeface on the other, both offline", async () => {
    const [laptop, phone] = await twoDevices();
    const settings = await laptop.library.readingSettings();
    await laptop.goOffline();
    await laptop.library.saveReadingSettings({ ...settings, theme: "day" });
    await nextMillisecond();
    await phone.library.saveReadingSettings({ ...settings, typeface: "atkinson" });
    await phone.library.syncNow();

    await laptop.goOnline();
    await syncAll(laptop, phone);

    for (const { library } of [laptop, phone]) {
      expect(await library.readingSettings()).toEqual({
        ...settings,
        theme: "day",
        typeface: "atkinson",
      });
    }
  });

  it("keep the newer change when both Devices change one, whichever sends first", async () => {
    const [laptop, phone] = await twoDevices();
    const settings = await laptop.library.readingSettings();

    // The laptop changes first, offline; the phone changes later and sends first.
    await laptop.goOffline();
    await laptop.library.saveReadingSettings({ ...settings, pageTurn: "none", theme: "day" });
    await nextMillisecond();
    await phone.library.saveReadingSettings({ ...settings, theme: "night" });
    await phone.library.syncNow();
    await laptop.goOnline();
    await syncAll(laptop, phone);

    for (const { library } of [laptop, phone]) {
      expect(await library.readingSettings()).toEqual({
        ...settings,
        theme: "night",
        pageTurn: "none",
      });
    }
  });

  it("are sent at once, and the other Device says so", async () => {
    const [laptop, phone] = await twoDevices();
    const changes = syncedChanges(phone.library);
    const settings = await laptop.library.readingSettings();

    await laptop.library.saveReadingSettings({ ...settings, theme: "night" });

    await vi.waitFor(() => expect(changes).toContainEqual({ kind: "reading-settings" }), {
      timeout: 15_000,
      interval: 200,
    });
    expect((await phone.library.readingSettings()).theme).toBe("night");
  }, 30_000);

  it("stay as Sync brought them when only another setting is changed here", async () => {
    const [laptop, phone] = await twoDevices();
    const settings = await laptop.library.readingSettings();
    await phone.library.saveReadingSettings({ theme: "night" });
    await syncAll(phone, laptop);

    // The laptop's controls may still show Paper: only the text size is saved.
    await laptop.library.saveReadingSettings({ textSize: 22 });
    await syncAll(laptop, phone);

    expect(await laptop.library.readingSettings()).toEqual({
      ...settings,
      textSize: 22,
      theme: "night",
    });
    expect((await phone.library.readingSettings()).theme).toBe("night");
  });

  it("aren't a change to sync when only this Device's own ones change", async () => {
    const [laptop] = await twoDevices();
    const settings = await laptop.library.readingSettings();

    await laptop.library.saveReadingSettings({ ...settings, textSize: 15, margins: "narrow" });

    expect(await laptop.library.pendingChanges()).toEqual([]);
  });

  it("chosen before signing in merge with the Account's, the newer winning", async () => {
    const email = newAddress();
    const laptop = await freshDevice();
    const phone = await freshDevice();
    const settings = await laptop.library.readingSettings();
    await laptop.library.saveReadingSettings({ ...settings, theme: "night" });
    await nextMillisecond();
    await phone.library.saveReadingSettings({ ...settings, typeface: "source-serif" });

    await signIn(laptop.library, email);
    await signIn(phone.library, email);
    await syncAll(laptop, phone);

    for (const { library } of [laptop, phone]) {
      expect(await library.readingSettings()).toEqual({
        ...settings,
        theme: "night",
        typeface: "source-serif",
      });
    }
  });

  it("of the Account a Device was signed in to before give way to those of the Account it joins", async () => {
    const [laptop, phone] = await twoDevices();
    const other = await freshDevice();
    const otherEmail = newAddress();
    await signIn(other.library, otherEmail);
    const settings = await other.library.readingSettings();
    await other.library.saveReadingSettings({ theme: "day" });
    await syncAll(other);
    await nextMillisecond();
    // Later, on the first Account, the phone chooses Night: the laptop follows.
    await phone.library.saveReadingSettings({ theme: "night" });
    await syncAll(phone, laptop);
    expect((await laptop.library.readingSettings()).theme).toBe("night");

    await laptop.library.signOut();
    await signIn(laptop.library, otherEmail);
    await syncAll(laptop);

    expect(await laptop.library.readingSettings()).toEqual({ ...settings, theme: "day" });
  });
});

/**
 * A Device of `email`'s Account on a later version of Margin, which pushes
 * what that version may: records this version can't read.
 */
async function laterDevice(email: string) {
  const post = ({
    path,
    body,
    authorization,
  }: {
    path: string;
    body: unknown;
    authorization?: string;
  }) =>
    fetch(`${API_BASE_PATH}${path}`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        ...(authorization ? { authorization } : {}),
      },
      body: JSON.stringify(body),
    });
  await post({ path: AUTH_PATHS.magicLink, body: { email } });
  const signedIn = await post({
    path: AUTH_PATHS.verify,
    body: {
      token: await lastSignInToken(email),
      device: { name: "A later Margin", kind: "computer" },
    },
  });
  const { accessToken } = SessionResponse.parse(await signedIn.json());
  const authorization = `Bearer ${accessToken}`;
  return {
    async push(body: Partial<PushRequest>) {
      const pushed = await post({
        path: SYNC_PATH,
        body: { books: [], readingPositions: [], ...body },
        authorization,
      });
      expect(pushed.status).toBe(200);
    },
    async pull() {
      const pulled = await fetch(`${API_BASE_PATH}${SYNC_PATH}?since=0`, {
        headers: { authorization },
      });
      return PullResponse.parse(await pulled.json());
    },
  };
}

describe("The Curl page-turn style", () => {
  it("chosen on one Device reads back as Curl there and applies on the other", async () => {
    const email = newAddress();
    const [laptop, phone] = [await freshDevice(), await freshDevice()];
    await signIn(laptop.library, email);
    await signIn(phone.library, email);

    await laptop.library.saveReadingSettings({ pageTurn: "curl" });
    await syncAll(laptop, phone);

    expect((await laptop.library.readingSettings()).pageTurn).toBe("curl");
    expect((await phone.library.readingSettings()).pageTurn).toBe("curl");
  });
});

describe("A page-turn style this Device doesn't know", () => {
  const realFetch = window.fetch.bind(window);
  afterEach(() => {
    window.fetch = realFetch;
  });

  async function pulledFlip() {
    const email = newAddress();
    const device = await freshDevice();
    await signIn(device.library, email);
    const later = await laterDevice(email);
    const updatedAt = Date.now();
    await later.push({
      readingSettings: [
        { setting: "pageTurn", value: "curl", updatedAt },
        { setting: "theme", value: "night", updatedAt },
      ],
    });
    // The API refuses a style it doesn't know: write a later API's into the pull.
    window.fetch = async (...request) => {
      const response = await realFetch(...request);
      const body = await response.text();
      return new Response(body === "" ? null : body.replaceAll('"curl"', '"flip"'), response);
    };
    await syncAll(device);
    window.fetch = realFetch;
    await nextMillisecond();
    const kept = async () =>
      (await later.pull()).readingSettings.find(({ setting }) => setting === "pageTurn")?.value;
    return { device, kept };
  }

  it("shows as Fade, and the rest of the pull applies", async () => {
    const { device } = await pulledFlip();

    expect(await device.library.readingSettings()).toMatchObject({
      theme: "night",
      pageTurn: "fade",
    });
  });

  it("parses in a pull even when the API of a later version names one this one never heard of", () => {
    const setting = {
      setting: "pageTurn",
      value: "flip",
      updatedAt: 1,
      deviceId: crypto.randomUUID(),
    };

    const page = PullResponse.parse({
      books: [],
      readingPositions: [],
      highlights: [],
      bookmarks: [],
      readingSettings: [setting],
      cursor: 1,
      more: false,
    });

    expect(page.readingSettings).toEqual([setting]);
  });

  it("stays the Account's when another setting is changed here", async () => {
    const { device, kept } = await pulledFlip();

    await device.library.saveReadingSettings({ theme: "day", textSize: 22 });
    await syncAll(device);

    expect(await kept()).toBe("curl");
    expect(await device.library.pendingChanges()).toEqual([]);
  });

  it("gives way to a style chosen here", async () => {
    const { device, kept } = await pulledFlip();

    await device.library.saveReadingSettings({ pageTurn: "none" });
    await syncAll(device);

    expect(await kept()).toBe("none");
    expect((await device.library.readingSettings()).pageTurn).toBe("none");
  });

  it("gives way to Fade chosen here, as in a tab still showing the style before the pull", async () => {
    const { device, kept } = await pulledFlip();

    await device.library.saveReadingSettings({ pageTurn: "fade" });
    await syncAll(device);

    expect(await kept()).toBe("fade");
  });
});

describe("A Book's kind", () => {
  const pulledBook = (fields: Record<string, unknown>) => {
    const stamp = { updatedAt: 1, deviceId: crypto.randomUUID() };
    const page = PullResponse.parse({
      books: [
        {
          id: crypto.randomUUID(),
          contentHash: "e".repeat(64),
          title: "A Book",
          author: null,
          language: null,
          chapterCount: 0,
          pageCount: 40,
          addedAt: 1,
          favorite: { value: false, ...stamp },
          status: { value: { status: "NEW" }, ...stamp },
          heldOn: [],
          ...fields,
        },
      ],
      readingPositions: [],
      highlights: [],
      bookmarks: [],
      readingSettings: [],
      cursor: 1,
      more: false,
    });
    return page.books.map(({ kind }) => kind);
  };

  it("sent by an API before kinds is EPUB", () => {
    expect(pulledBook({})).toEqual(["epub"]);
  });

  it("this version can't open is kept as received", () => {
    expect(pulledBook({ kind: "djvu" })).toEqual(["djvu"]);
  });

  it("of a Book imported here is sent as EPUB", async () => {
    const email = newAddress();
    const laptop = await freshDevice();
    await signIn(laptop.library, email);
    await importOne(laptop.library, buildEpub(BOOK));
    expect(await laptop.library.syncNow()).toEqual({ status: "synced" });

    const later = await laterDevice(email);

    expect((await later.pull()).books.map(({ kind }) => kind)).toEqual(["epub"]);
  });
});

describe("A PDF Book on two Devices", () => {
  it("imported on one is Not on this Device on the other until its file is imported there", async () => {
    const [laptop, phone] = await twoDevices();
    const file = await fixture("text-with-outline.pdf");
    const onLaptop = await importOne(laptop.library, file);
    await laptop.library.setFavorite({ bookId: onLaptop.id, favorite: true });
    await syncAll(laptop, phone);

    expect(await phone.library.books()).toEqual([]);
    expect(await phone.library.booksOnOtherDevices()).toMatchObject([
      {
        id: onLaptop.id,
        kind: "pdf",
        title: "Frankenstein: Letters and Two Chapters",
        author: "Mary Shelley",
        pageCount: 15,
        favorite: true,
        cover: { kind: "generated" },
      },
    ]);

    const onPhone = await importOne(phone.library, file);
    await syncAll(phone, laptop);

    expect(onPhone).toMatchObject({ id: onLaptop.id, kind: "pdf", favorite: true });
    expect(await phone.library.booksOnOtherDevices()).toEqual([]);
    expect((await onlyBook(laptop.library)).id).toBe(onLaptop.id);
  });

  it("imported here too, comes with its Highlights, Notes, Bookmarks and Reading position", async () => {
    const [laptop, phone] = await twoDevices();
    const file = await fixture("text-with-outline.pdf");
    const { id: bookId } = await importOne(laptop.library, file);
    const made = await laptop.library.addHighlight({
      bookId,
      kind: "pdf",
      start: { page: 5, offset: 20 },
      end: { page: 5, offset: 44 },
      colour: "GREEN",
      text: "a passage",
    });
    if (!made) throw new Error("No Highlight");
    await laptop.library.setNote({ highlightId: made.id, note: "A thought." });
    const bookmark = await laptop.library.addBookmark({
      bookId,
      kind: "pdf",
      page: 8,
      offset: 0,
      text: "Chapter 1",
    });
    const position = { kind: "pdf", page: 9, offset: 0 } as const;
    await laptop.library.recordPosition({ bookId, cause: "page-turn", ...position });
    await syncAll(laptop, phone);

    const onPhone = await importOne(phone.library, file);

    expect(onPhone).toMatchObject({ id: bookId, status: "READING", progress: { page: 9 } });
    const highlights = await phone.library.highlights(bookId);
    expect(highlights).toEqual(await laptop.library.highlights(bookId));
    expect(highlights).toMatchObject([
      {
        id: made.id,
        kind: "pdf",
        start: { page: 5, offset: 20 },
        end: { page: 5, offset: 44 },
        colour: "GREEN",
        note: "A thought.",
      },
    ]);
    expect(await phone.library.bookmarks(bookId)).toEqual([bookmark]);
    expect(await phone.library.open(bookId)).toMatchObject({ reading: { position } });
  });

  it("Removed on one is listed there among the Books on other Devices", async () => {
    const [laptop, phone] = await twoDevices();
    const file = await fixture("text-without-outline.pdf");
    const book = await importOne(laptop.library, file);
    await syncAll(laptop, phone);
    await importOne(phone.library, file);
    await syncAll(phone, laptop);

    await laptop.library.remove(book.id);
    await syncAll(laptop, phone);

    expect(await laptop.library.books()).toEqual([]);
    expect(await laptop.library.booksOnOtherDevices()).toMatchObject([{ id: book.id }]);
    expect((await onlyBook(phone.library)).id).toBe(book.id);
  });

  it("imported before signing in reaches the Account", async () => {
    const email = newAddress();
    const laptop = await freshDevice();
    await importOne(laptop.library, await fixture("text-without-outline.pdf"));

    await signIn(laptop.library, email);
    expect(await laptop.library.syncNow()).toEqual({ status: "synced" });

    expect((await (await laterDevice(email)).pull()).books).toMatchObject([
      { kind: "pdf", title: "text-without-outline", pageCount: 3 },
    ]);
  });
});

/** Make a Device's stored library look as version 14 left it, its parked locations PDF ones. */
async function backToVersionFourteen({ name }: TestDevice): Promise<void> {
  const now = new Dexie(name);
  await now.open();
  const rows = new Map<string, unknown[]>();
  for (const table of now.tables) rows.set(table.name, await table.toArray());
  const schema = Object.fromEntries(
    now.tables.map((table) => [
      table.name,
      [table.schema.primKey, ...table.schema.indexes].map(({ src }) => src).join(","),
    ]),
  );
  await now.delete();
  const old = new Dexie(name);
  old.version(14).stores(schema);
  for (const [table, stored] of rows) await old.table(table).bulkAdd(stored);
  await old.table("unknownLocations").toCollection().modify({ "record.location.kind": "pdf" });
  old.close();
}

describe("A PDF location on two Devices", () => {
  it("as a Reading position, opens the Book there on the other Device", async () => {
    const [laptop, phone] = await twoDevices();
    const file = await fixture("text-with-outline.pdf");
    const { id: bookId } = await importOnBoth({ laptop, phone, file });
    await syncAll(phone, laptop);
    const changes = syncedChanges(phone.library);
    const location = { kind: "pdf", page: 9, offset: 0 } as const;

    await laptop.library.recordPosition({ bookId, cause: "page-turn", ...location });
    await syncAll(laptop, phone);

    expect(changes).toContainEqual({ kind: "reading-position", bookId, location });
    expect(await phone.library.open(bookId)).toMatchObject({ reading: { position: location } });
    expect(await onlyBook(phone.library)).toMatchObject({
      status: "READING",
      progress: { chapter: 5, page: 9 },
    });
  });

  it("as a Bookmark, shows on the other Device until deleted on either", async () => {
    const email = newAddress();
    const [laptop, phone] = [await freshDevice(), await freshDevice()];
    await signIn(laptop.library, email);
    await signIn(phone.library, email);
    const file = await fixture("text-with-outline.pdf");
    const { id: bookId } = await importOnBoth({ laptop, phone, file });
    const changes = syncedChanges(phone.library);

    const saved = await laptop.library.addBookmark({
      bookId,
      kind: "pdf",
      page: 5,
      offset: 0,
      text: "Letter 2\u0000",
    });
    await syncAll(laptop, phone);

    const later = await laterDevice(email);
    expect((await later.pull()).bookmarks).toEqual([
      {
        id: saved?.id,
        bookId,
        location: { kind: "pdf", page: 5, offset: 0 },
        page: 5,
        snippet: "Letter 2",
        createdAt: saved?.createdAt,
        deletedAt: null,
      },
    ]);
    expect(changes).toContainEqual({ kind: "bookmark", bookId });
    expect(await phone.library.bookmarks(bookId)).toEqual([saved]);

    await phone.library.removeBookmark(saved?.id ?? "");
    await syncAll(phone, laptop);

    expect(await laptop.library.bookmarks(bookId)).toEqual([]);
  });

  it("parked by an earlier version is shown once this one syncs, its records stored with the rest", async () => {
    const email = newAddress();
    const phone = await freshDevice();
    relabelPulledPdfs(phone);
    await signIn(phone.library, email);
    const { contentHash } = await importOne(
      (await freshDevice()).library,
      await fixture("text-without-outline.pdf"),
    );
    const bookId = crypto.randomUUID();
    const id = crypto.randomUUID();
    const at = { kind: "pdf", page: 2, offset: 7 } as const;
    const updatedAt = Date.now();
    await (
      await laterDevice(email)
    ).push({
      books: [
        {
          id: bookId,
          contentHash: ContentHash.parse(contentHash),
          kind: "pdf",
          title: "A PDF",
          author: null,
          language: null,
          chapterCount: 0,
          pageCount: 3,
          addedAt: updatedAt,
        },
      ],
      readingPositions: [
        { bookId, location: at, chapter: null, page: 2, fraction: 0.5, updatedAt },
      ],
      highlights: [
        {
          id,
          bookId,
          location: { kind: "pdf", start: at, end: { page: 2, offset: 20 } },
          text: "aaaa",
          colour: "YELLOW",
          note: "Mine",
          createdAt: updatedAt,
          place: { page: 2, chapter: null },
          deletedAt: null,
        },
      ],
      bookmarks: [
        {
          id,
          bookId,
          location: at,
          page: 2,
          snippet: "aaaa",
          createdAt: updatedAt,
          deletedAt: null,
        },
      ],
    });
    expect(await phone.library.syncNow()).toEqual({ status: "synced" });
    phone.library.close();
    await backToVersionFourteen(phone);
    vi.restoreAllMocks();

    const library = await freshLibrary(phone.name, { apiBase: phone.apiBase });
    const raw = new Dexie(phone.name);
    await raw.open();
    expect(await raw.table("unknownLocations").count()).toBe(3);
    expect(await library.syncNow()).toEqual({ status: "synced" });

    expect(await raw.table("unknownLocations").count()).toBe(0);
    expect(await raw.table("readingPositions").toArray()).toMatchObject([{ bookId, ...at }]);
    expect(await raw.table("highlights").toArray()).toMatchObject([
      { id, kind: "pdf", start: { page: 2, offset: 7 }, note: "Mine" },
    ]);
    expect(await raw.table("bookmarks").toArray()).toMatchObject([{ id, ...at }]);
    raw.close();
    expect(await library.bookmarks(bookId)).toMatchObject([{ id, ...at, snippet: "aaaa" }]);
    expect(await library.highlights(bookId)).toMatchObject([
      { id, kind: "pdf", start: { page: 2, offset: 7 }, colour: "YELLOW", note: "Mine" },
    ]);
  });
});

/** This API takes only the kinds this version knows, so a later kind is faked in the pull. */
function relabelPulledPdfs({ apiBase }: TestDevice): void {
  const send = window.fetch.bind(window);
  vi.spyOn(window, "fetch").mockImplementation(async (input, init) => {
    const response = await send(input, init);
    const url = new URL(input instanceof Request ? input.url : input, location.href);
    const isPull =
      url.pathname === `${apiBase}${SYNC_PATH}` &&
      (input instanceof Request ? input.method : (init?.method ?? "GET")) === "GET";
    if (!isPull || !response.ok) return response;
    const page = PullResponse.parse(await response.json());
    const relabel = <T extends { location: { kind: string } }>(record: T): T =>
      record.location.kind === "pdf"
        ? { ...record, location: { ...record.location, kind: "djvu" } }
        : record;
    return Response.json({
      ...page,
      books: page.books.map((book) => (book.kind === "pdf" ? { ...book, kind: "djvu" } : book)),
      readingPositions: page.readingPositions.map(relabel),
      highlights: page.highlights.map(relabel),
      bookmarks: page.bookmarks.map(relabel),
    });
  });
}

describe("A Book of a kind this version can't open", () => {
  async function bookFromLaterVersion() {
    const email = newAddress();
    const phone = await freshDevice();
    relabelPulledPdfs(phone);
    await signIn(phone.library, email);
    const later = await laterDevice(email);
    const sent = {
      id: crypto.randomUUID(),
      contentHash: ContentHash.parse("f".repeat(64)),
      kind: "pdf" as const,
      title: "A Later Book",
      author: "Ann Author",
      language: null,
      chapterCount: 0,
      pageCount: 40,
      addedAt: Date.now(),
    };
    await later.push({ books: [sent], booksOnDevice: [{ bookId: sent.id, held: true }] });
    expect(await phone.library.syncNow()).toEqual({ status: "synced" });
    return { phone, later, sent };
  }

  it("is listed in the library with its title, author and Generated cover, not among the Books on other Devices", async () => {
    const { phone, sent } = await bookFromLaterVersion();

    const [listed, ...others] = await phone.library.books();

    expect(others).toEqual([]);
    expect(listed).toMatchObject({
      id: sent.id,
      kind: "unsupported",
      title: "A Later Book",
      author: "Ann Author",
      cover: { kind: "generated" },
    });
    expect(await phone.library.booksOnOtherDevices()).toEqual([]);
  });

  it("can be made a Favorite and marked Finished, and the API keeps its kind", async () => {
    const { phone, later, sent } = await bookFromLaterVersion();

    await phone.library.setFavorite({ bookId: sent.id, favorite: true });
    await phone.library.markFinished(sent.id);
    expect(await phone.library.syncNow()).toEqual({ status: "synced" });

    expect(await onlyBook(phone.library)).toMatchObject({ favorite: true, status: "FINISHED" });
    expect((await later.pull()).books).toMatchObject([
      {
        id: sent.id,
        kind: "pdf",
        favorite: { value: true },
        status: { value: { status: "FINISHED" } },
      },
    ]);
  });

  it("can be Removed here, leaving it as it was on the API", async () => {
    const { phone, later, sent } = await bookFromLaterVersion();
    const before = await later.pull();

    await phone.library.remove(sent.id);
    expect(await phone.library.syncNow()).toEqual({ status: "synced" });

    expect(await phone.library.books()).toEqual([]);
    expect(await phone.library.booksOnOtherDevices()).toEqual([]);
    expect((await later.pull()).books).toEqual(before.books);
  });

  it("Removed here, isn't sent to an Account this Device signs in to later", async () => {
    const { phone, sent } = await bookFromLaterVersion();
    await phone.library.remove(sent.id);
    await phone.library.signOut();

    const second = newAddress();
    await signIn(phone.library, second);
    expect(await phone.library.syncNow()).toEqual({ status: "synced" });

    expect((await (await laterDevice(second)).pull()).books).toEqual([]);
  });

  it("made a Favorite after signing in to another Account, isn't sent to that Account", async () => {
    const { phone, sent } = await bookFromLaterVersion();
    await phone.library.signOut();
    const second = newAddress();
    await signIn(phone.library, second);

    await phone.library.setFavorite({ bookId: sent.id, favorite: true });
    expect(await phone.library.syncNow()).toEqual({ status: "synced" });

    expect((await (await laterDevice(second)).pull()).books).toEqual([]);
  });

  it("becomes an EPUB Book here when an EPUB with the same file is imported", async () => {
    const file = buildEpub(BOOK);
    const { contentHash } = await importOne((await freshDevice()).library, file);
    const email = newAddress();
    const phone = await freshDevice();
    await signIn(phone.library, email);
    const later = await laterDevice(email);
    const other = {
      id: crypto.randomUUID(),
      contentHash: ContentHash.parse(contentHash),
      kind: "pdf" as const,
      title: "A Later Book",
      author: null,
      language: null,
      chapterCount: 0,
      pageCount: 40,
      addedAt: Date.now(),
    };
    await later.push({ books: [other] });
    expect(await phone.library.syncNow()).toEqual({ status: "synced" });

    const imported = await importOne(phone.library, file);

    expect(imported).toMatchObject({ id: other.id, kind: "epub" });
    expect((await phone.library.open(other.id)).status).toBe("opened");
  });

  it("won't open, saying Margin needs updating, and shows on its Book detail page", async () => {
    const { phone, sent } = await bookFromLaterVersion();
    const book = await onlyBook(phone.library);

    expect(await phone.library.open(sent.id)).toEqual({
      status: "failed",
      reason: "unsupported",
      book,
    });
    expect(await phone.library.bookDetail(sent.id)).toMatchObject({ book, chapters: [] });
  });
});

describe("A location this version of Margin can't read", () => {
  it("sent bare by an API before locations reads as a CFI in an EPUB", () => {
    const cfi = "epubcfi(/6/4!/4/2/1:4096)";
    const span = "epubcfi(/6/4!/4/2,/1:10,/1:60)";
    const bookId = crypto.randomUUID();
    const stamp = { updatedAt: 1, deviceId: crypto.randomUUID() };

    const page = PullResponse.parse({
      books: [],
      readingPositions: [
        { bookId, cfi, chapter: 2, page: 4, fraction: 0.1, ...stamp, deviceKind: "phone" },
      ],
      highlights: [
        {
          id: crypto.randomUUID(),
          bookId,
          cfi: span,
          text: "aaaa",
          colour: { value: "GREEN", ...stamp },
          note: { value: null, ...stamp },
          createdAt: 1,
          place: null,
          deletedAt: null,
        },
      ],
      bookmarks: [
        {
          id: crypto.randomUUID(),
          bookId,
          cfi,
          page: 5,
          snippet: "a",
          createdAt: 1,
          deletedAt: null,
        },
      ],
      readingSettings: [],
      cursor: 3,
      more: false,
    });

    expect(page.readingPositions.map(({ location }) => location)).toEqual([{ kind: "epub", cfi }]);
    expect(page.highlights.map(({ location }) => location)).toEqual([{ kind: "epub", cfi: span }]);
    expect(page.bookmarks.map(({ location }) => location)).toEqual([{ kind: "epub", cfi }]);
  });

  it("is kept as received and never shown, while the rest of the pull applies", async () => {
    const email = newAddress();
    const laptop = await freshDevice();
    const phone = await freshDevice();
    relabelPulledPdfs(phone);
    await signIn(laptop.library, email);
    await signIn(phone.library, email);
    const epub = await importOne(laptop.library, buildEpub(BOOK));
    const saved = await laptop.library.addBookmark({
      bookId: epub.id,
      kind: "epub",
      cfi: cfiAt({ spine: 1, offset: 100 }),
      text: "aaaa",
    });
    expect(await laptop.library.syncNow()).toEqual({ status: "synced" });
    const later = await laterDevice(email);
    const pdf = {
      id: crypto.randomUUID(),
      contentHash: ContentHash.parse("d".repeat(64)),
      kind: "pdf" as const,
      title: "A PDF",
      author: null,
      language: null,
      chapterCount: 0,
      pageCount: 40,
      addedAt: Date.now(),
    };
    const at = { kind: "pdf", page: 7, offset: 120 } as const;
    const inPdf = {
      readingPositions: [
        {
          bookId: pdf.id,
          location: at,
          chapter: null,
          page: 7,
          fraction: 0.15,
          updatedAt: Date.now(),
        },
      ],
      highlights: [
        {
          id: crypto.randomUUID(),
          bookId: pdf.id,
          location: { kind: "pdf", start: at, end: { page: 8, offset: 40 } },
          text: "aaaa",
          colour: "YELLOW",
          note: null,
          createdAt: Date.now(),
          place: { page: 7, chapter: null },
          deletedAt: null,
        },
      ],
      bookmarks: [
        {
          id: crypto.randomUUID(),
          bookId: pdf.id,
          location: at,
          page: 7,
          snippet: "aaaa",
          createdAt: Date.now(),
          deletedAt: null,
        },
      ],
    } satisfies Partial<PushRequest>;
    await later.push({ books: [pdf], ...inPdf });

    expect(await phone.library.syncNow()).toEqual({ status: "synced" });

    expect(await phone.library.bookmarks(epub.id)).toEqual([saved]);
    expect(await phone.library.bookmarks(pdf.id)).toEqual([]);
    expect(await phone.library.highlights(pdf.id)).toEqual([]);
    const raw = new Dexie(phone.name);
    await raw.open();
    expect(await raw.table("unknownLocations").count()).toBe(3);
    raw.close();
  });

  it("stays as it was on the API when this Device sends its own changes", async () => {
    const email = newAddress();
    const phone = await freshDevice();
    relabelPulledPdfs(phone);
    await signIn(phone.library, email);
    const later = await laterDevice(email);
    const pdf = {
      id: crypto.randomUUID(),
      contentHash: ContentHash.parse("e".repeat(64)),
      kind: "pdf" as const,
      title: "A PDF",
      author: null,
      language: null,
      chapterCount: 0,
      pageCount: 40,
      addedAt: Date.now(),
    };
    const at = { kind: "pdf", page: 7, offset: 120 } as const;
    const span = { kind: "pdf", start: at, end: { page: 8, offset: 40 } } as const;
    const highlightId = crypto.randomUUID();
    await later.push({
      books: [pdf],
      readingPositions: [
        {
          bookId: pdf.id,
          location: at,
          chapter: null,
          page: 7,
          fraction: 0.15,
          updatedAt: Date.now(),
        },
      ],
      highlights: [
        {
          id: highlightId,
          bookId: pdf.id,
          location: span,
          text: "aaaa",
          colour: "YELLOW",
          note: null,
          createdAt: Date.now(),
          place: { page: 7, chapter: null },
          deletedAt: null,
        },
      ],
      bookmarks: [
        {
          id: crypto.randomUUID(),
          bookId: pdf.id,
          location: at,
          page: 7,
          snippet: "aaaa",
          createdAt: Date.now(),
          deletedAt: null,
        },
      ],
    });
    const before = await later.pull();
    expect(await phone.library.syncNow()).toEqual({ status: "synced" });

    const epub = await importOne(phone.library, buildEpub(BOOK));
    const cfi = cfiAt({ spine: 1, offset: 100 });
    await phone.library.recordPosition({ bookId: epub.id, kind: "epub", cfi, cause: "page-turn" });
    await phone.library.addBookmark({ bookId: epub.id, kind: "epub", cfi, text: "aaaa" });
    expect(await phone.library.syncNow()).toEqual({ status: "synced" });

    const after = await later.pull();
    const ofPdf = <T extends { bookId: string }>(records: T[]) =>
      records.filter(({ bookId }) => bookId === pdf.id);
    expect(ofPdf(after.readingPositions)).toEqual(before.readingPositions);
    expect(ofPdf(after.highlights)).toEqual(before.highlights);
    expect(ofPdf(after.bookmarks)).toEqual(before.bookmarks);
    expect(after.bookmarks).toHaveLength(2);
  });

  it("from one Account is forgotten when this Device signs in to another", async () => {
    const first = newAddress();
    const phone = await freshDevice();
    relabelPulledPdfs(phone);
    await signIn(phone.library, first);
    const later = await laterDevice(first);
    const pdf = {
      id: crypto.randomUUID(),
      contentHash: ContentHash.parse("f".repeat(64)),
      kind: "pdf" as const,
      title: "A PDF",
      author: null,
      language: null,
      chapterCount: 0,
      pageCount: 40,
      addedAt: Date.now(),
    };
    await later.push({
      books: [pdf],
      bookmarks: [
        {
          id: crypto.randomUUID(),
          bookId: pdf.id,
          location: { kind: "pdf", page: 7, offset: 120 },
          page: 7,
          snippet: "aaaa",
          createdAt: Date.now(),
          deletedAt: null,
        },
      ],
    });
    expect(await phone.library.syncNow()).toEqual({ status: "synced" });
    const unknown = async () => {
      const raw = new Dexie(phone.name);
      await raw.open();
      const count = await raw.table("unknownLocations").count();
      raw.close();
      return count;
    };
    expect(await unknown()).toBe(1);

    await phone.library.signOut();
    await signIn(phone.library, newAddress());
    expect(await phone.library.syncNow()).toEqual({ status: "synced" });

    expect(await unknown()).toBe(0);
  });
});

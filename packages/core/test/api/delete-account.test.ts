import { isRangeCfi } from "@margin/epub";
import { describe, expect, it } from "vitest";
import type { Library } from "../../src/index";
import { buildEpub, cfiAt, text } from "../epub-builder";
import { importOne, openOne } from "../library-helper";
import { freshDevice, type TestDevice } from "../support/devices";
import { newAddress, signIn } from "../support/sign-in";

const BOOK = {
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

/** Sync each Device in turn, then the first again, so each has every other's changes. */
async function syncAll(...devices: TestDevice[]): Promise<void> {
  for (const { library } of [...devices, ...devices.slice(0, 1)]) {
    expect(await library.syncNow()).toEqual({ status: "synced" });
  }
}

/** Import a Book of its own on a Device, read into, with a Highlight, a Note and a Bookmark. */
async function readOn(library: Library, title: string) {
  const book = await importOne(library, buildEpub({ ...BOOK, title }));
  await openOne(library, book.id);
  await library.recordPosition({
    bookId: book.id,
    kind: "epub",
    cfi: cfiAt({ spine: 0, offset: 1200 }),
    cause: "page-turn",
  });
  const highlight = await library.addHighlight({
    bookId: book.id,
    kind: "epub",
    cfi: PASSAGE,
    colour: "GREEN",
    text: "a passage",
  });
  if (!highlight) throw new Error("Highlight not made");
  await library.setNote({ highlightId: highlight.id, note: `Noted on ${title}` });
  await library.addBookmark({
    bookId: book.id,
    kind: "epub",
    cfi: cfiAt({ spine: 1, offset: 0 }),
    text: "x",
  });
  await library.setFavorite({ bookId: book.id, favorite: true });
  return book;
}

/** Everything a reader keeps on a Device, as the Library hands it out. */
async function everythingIn(library: Library) {
  const books = [...(await library.books()), ...(await library.booksOnOtherDevices())];
  return {
    books: await library.books(),
    perBook: await Promise.all(
      books.map(async (book) => ({
        highlights: await library.highlights(book.id),
        bookmarks: await library.bookmarks(book.id),
        detail: await library.bookDetail(book.id),
      })),
    ),
    notes: await library.highlightsByBook(),
    settings: await library.readingSettings(),
  };
}

/** Two Devices on one Account, each with a Book of its own read and marked, synced. */
async function twoReadingDevices() {
  const email = newAddress();
  const laptop = await freshDevice();
  const phone = await freshDevice();
  const onLaptop = await readOn(laptop.library, "Read on the laptop");
  const onPhone = await readOn(phone.library, "Read on the phone");
  await signIn(laptop.library, email);
  await signIn(phone.library, email);
  await syncAll(laptop, phone);
  return { email, laptop, phone, onLaptop, onPhone };
}

describe("Delete Account", () => {
  it("signs out the Device that deletes it and every other, each keeping every record", async () => {
    const { laptop, phone } = await twoReadingDevices();
    const before = {
      laptop: await everythingIn(laptop.library),
      phone: await everythingIn(phone.library),
    };
    expect(before.phone.notes).toHaveLength(2);

    expect(await laptop.library.deleteAccount()).toEqual({ status: "deleted" });

    expect(laptop.library.account()).toEqual({ status: "signed-out" });
    expect(await laptop.library.syncNow()).toEqual({ status: "signed-out" });
    // The other Device learns on its next request.
    expect(phone.library.account().status).toBe("signed-in");
    expect(await phone.library.syncNow()).toEqual({ status: "signed-out" });
    expect(phone.library.account()).toEqual({ status: "signed-out-elsewhere" });
    expect(await everythingIn(laptop.library)).toEqual({
      ...before.laptop,
      // Signed out, a Device lists no Books on other Devices.
      perBook: before.laptop.perBook.slice(0, 1),
    });
    expect(await everythingIn(phone.library)).toEqual({
      ...before.phone,
      perBook: before.phone.perBook.slice(0, 1),
    });
    expect(await laptop.library.highlightsByBook()).toEqual(before.laptop.notes);
  });

  it("starts an empty Account when the address signs in again, into which each Device's library merges", async () => {
    const { email, laptop, phone, onLaptop, onPhone } = await twoReadingDevices();
    const laptopHighlights = await laptop.library.highlights(onLaptop.id);
    const phoneHighlights = await phone.library.highlights(onPhone.id);
    await laptop.library.deleteAccount();
    await phone.library.syncNow();

    await signIn(laptop.library, email);
    await syncAll(laptop);

    // Nothing of the deleted Account comes back: the phone's Book isn't known until it signs in.
    expect(await laptop.library.booksOnOtherDevices()).toEqual([]);

    await signIn(phone.library, email);
    await syncAll(laptop, phone);

    expect(await laptop.library.books()).toMatchObject([{ id: onLaptop.id }]);
    expect(await laptop.library.booksOnOtherDevices()).toMatchObject([{ id: onPhone.id }]);
    expect(await phone.library.books()).toMatchObject([{ id: onPhone.id }]);
    expect(await phone.library.booksOnOtherDevices()).toMatchObject([{ id: onLaptop.id }]);
    for (const library of [laptop.library, phone.library]) {
      expect(await library.highlights(onLaptop.id)).toEqual(laptopHighlights);
      expect(await library.highlights(onPhone.id)).toEqual(phoneHighlights);
    }
  });

  it("deletes nothing while offline, staying signed in", async () => {
    const { laptop, phone } = await twoReadingDevices();
    await laptop.goOffline();

    expect(await laptop.library.deleteAccount()).toEqual({ status: "offline" });

    expect(laptop.library.account().status).toBe("signed-in");
    await laptop.goOnline();
    await syncAll(laptop, phone);
  });

  it("is signed out on a Device that isn't signed in", async () => {
    const device = await freshDevice();

    expect(await device.library.deleteAccount()).toEqual({ status: "signed-out" });
  });
});

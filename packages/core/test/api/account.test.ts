import { isRangeCfi, type RangeCfi } from "@margin/epub";
import { describe, expect, it } from "vitest";
import { ACCOUNT_PATH, API_BASE_PATH, AUTH_PATHS } from "../../src/api";
import type { Library } from "../../src/index";
import { buildEpub, cfiAt, text } from "../epub-builder";
import { freshLibrary, importOne, openOne } from "../library-helper";
import { freshDevice } from "../support/devices";
import { holdNextAnswer } from "../support/hold-answer";
import { accountStates, lastSignInToken, newAddress, signIn } from "../support/sign-in";

const BOOK = {
  title: "Two Chapters",
  chapters: [
    { title: "One", body: `<p>${text(3 * 1024)}</p>` },
    { title: "Two", body: `<p>${text(2 * 1024)}</p>` },
  ],
};

function passage(): RangeCfi {
  const cfi = "epubcfi(/6/2!/4/2,/1:10,/1:60)";
  if (!isRangeCfi(cfi)) throw new Error(`Not a range CFI: ${cfi}`);
  return cfi;
}

/** Everything a reader keeps on this Device, as the Library hands it out. */
async function everythingIn(library: Library) {
  const books = await library.books();
  return {
    books,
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

describe("the Account", () => {
  it("is signed out in a new library", async () => {
    const library = await freshLibrary();

    expect(library.account()).toEqual({ status: "signed-out" });
  });

  it("is signed in with a link sent to the reader's email, and tells subscribers", async () => {
    const library = await freshLibrary();
    const states = accountStates(library);
    const email = newAddress();

    expect(await library.requestSignInLink(email)).toEqual({ status: "sent", email });
    const signedIn = await library.completeSignIn(await lastSignInToken(email));

    expect(signedIn).toEqual({ status: "signed-in", email });
    expect(library.account()).toEqual({ status: "signed-in", email });
    expect(states).toEqual([{ status: "signed-out" }, { status: "signed-in", email }]);
  });

  it("is known by the address however it was typed", async () => {
    const library = await freshLibrary();
    const email = newAddress();

    expect(await library.requestSignInLink(`  ${email.toUpperCase()}`)).toEqual({
      status: "sent",
      email,
    });
    await library.completeSignIn(await lastSignInToken(email));

    expect(library.account()).toEqual({ status: "signed-in", email });
  });

  it("stays signed in when the library is reopened, its session restored from the cookie", async () => {
    const name = `test-${crypto.randomUUID()}`;
    const first = await freshLibrary(name);
    const email = await signIn(first);
    first.close();

    const reopened = await freshLibrary(name);

    expect(reopened.account()).toEqual({ status: "signed-in", email });
    expect(await reopened.checkAccount()).toEqual({ status: "signed-in", email });
  });

  it("is signed out elsewhere on reopening once this Device's session has ended", async () => {
    const name = `test-${crypto.randomUUID()}`;
    const first = await freshLibrary(name);
    await signIn(first);
    first.close();
    // The session ends without the Library knowing, as when the cookie is cleared.
    await fetch(`${API_BASE_PATH}/auth/logout`, { method: "POST" });

    const reopened = await freshLibrary(name);

    expect(await reopened.checkAccount()).toEqual({ status: "signed-out-elsewhere" });
    expect(reopened.account()).toEqual({ status: "signed-out-elsewhere" });
  });

  it("is signed out by Sign out, which keeps every Book, Highlight, Note and Bookmark", async () => {
    const library = await freshLibrary();
    const book = await importOne(library, buildEpub(BOOK));
    await openOne(library, book.id);
    await library.recordPosition({
      bookId: book.id,
      kind: "epub",
      cfi: cfiAt({ spine: 0, offset: 1200 }),
      cause: "page-turn",
    });
    await library.addBookmark({
      bookId: book.id,
      kind: "epub",
      cfi: cfiAt({ spine: 1, offset: 0 }),
      text: "x",
    });
    const highlight = await library.addHighlight({
      bookId: book.id,
      kind: "epub",
      cfi: passage(),
      colour: "GREEN",
      text: "a passage",
    });
    if (!highlight) throw new Error("Highlight not made");
    await library.setNote({ highlightId: highlight.id, note: "Worth keeping" });
    await library.setFavorite({ bookId: book.id, favorite: true });
    await signIn(library);
    const before = await everythingIn(library);

    await library.signOut();

    expect(library.account()).toEqual({ status: "signed-out" });
    expect(await everythingIn(library)).toEqual(before);
    expect(before.perBook[0]?.highlights[0]?.note).toBe("Worth keeping");
    expect(before.perBook[0]?.bookmarks).toHaveLength(1);
  });

  it("stays signed out after Sign out when the library is reopened", async () => {
    const name = `test-${crypto.randomUUID()}`;
    const first = await freshLibrary(name);
    await signIn(first);
    await first.signOut();
    first.close();

    const reopened = await freshLibrary(name);

    expect(reopened.account()).toEqual({ status: "signed-out" });
    expect(await reopened.checkAccount()).toEqual({ status: "signed-out" });
  });

  it("can sign in as another address while signed in, keeping the new session", async () => {
    const name = `test-${crypto.randomUUID()}`;
    const library = await freshLibrary(name);
    await signIn(library);
    const second = newAddress();

    await signIn(library, second);
    library.close();
    const reopened = await freshLibrary(name);

    expect(await reopened.checkAccount()).toEqual({ status: "signed-in", email: second });
  });

  it("can sign in again after signing out", async () => {
    const library = await freshLibrary();
    const email = await signIn(library);
    await library.signOut();

    await signIn(library, email);

    expect(library.account()).toEqual({ status: "signed-in", email });
  });
});

describe.each(["this tab", "another tab"] as const)("An Account joined in %s", (joinedIn) => {
  it.each([
    {
      request: "a refused refresh",
      method: "POST",
      path: AUTH_PATHS.refresh,
      send: (tab: Library) => tab.checkAccount(),
      leaveFirst: true,
    },
    {
      request: "a sign-out",
      method: "POST",
      path: AUTH_PATHS.logout,
      send: (tab: Library) => tab.signOut(),
      leaveFirst: false,
    },
    {
      request: "an Account deletion",
      method: "DELETE",
      path: ACCOUNT_PATH,
      send: (tab: Library) => tab.deleteAccount(),
      leaveFirst: false,
    },
  ] as const)(
    "stays when the answer to $request sent before it arrives",
    async ({ method, path, send, leaveFirst }) => {
      const device = await freshDevice();
      await signIn(device.library);
      // Off, so no Sync run refreshes the session first.
      await device.library.setSyncSwitch(false);
      const { name, apiBase } = device;
      // Opened offline, so its session is still to be refreshed.
      await device.goOffline();
      const thisTab = await freshLibrary(name, { apiBase });
      await thisTab.checkAccount();
      await device.goOnline();
      if (leaveFirst) await device.library.signOut();
      const answer = holdNextAnswer({ device, method, path });

      const sent = send(thisTab);
      await answer.held;
      const joined = joinedIn === "this tab" ? thisTab : device.library;
      const email = await signIn(joined);
      answer.release();
      await sent;

      expect(joined.account()).toEqual({ status: "signed-in", email });
      const reopened = await freshLibrary(name, { apiBase });
      expect(reopened.account()).toEqual({ status: "signed-in", email });
    },
  );
});

describe("Leaving an Account", () => {
  it.each([
    {
      request: "Sign out",
      method: "POST",
      path: AUTH_PATHS.logout,
      send: (library: Library) => library.signOut(),
    },
    {
      request: "Delete Account",
      method: "DELETE",
      path: ACCOUNT_PATH,
      send: (library: Library) => library.deleteAccount(),
    },
  ] as const)(
    "with $request is signed out here, though a Sync run learned of it first",
    async ({ method, path, send }) => {
      const device = await freshDevice();
      await signIn(device.library);
      const answer = holdNextAnswer({ device, method, path });

      const sent = send(device.library);
      await answer.held;
      expect(await device.library.syncNow()).toEqual({ status: "signed-out" });
      expect(device.library.account()).toEqual({ status: "signed-out-elsewhere" });
      answer.release();
      await sent;

      expect(device.library.account()).toEqual({ status: "signed-out" });
    },
  );
});

describe("a sign-in link", () => {
  it("signs in once", async () => {
    const library = await freshLibrary();
    const email = newAddress();
    await library.requestSignInLink(email);
    const token = await lastSignInToken(email);
    await library.completeSignIn(token);
    await library.signOut();

    expect(await library.completeSignIn(token)).toEqual({ status: "link-not-valid" });
    expect(library.account()).toEqual({ status: "signed-out" });
  });

  it("that no longer works leaves a signed-in Device signed in", async () => {
    const name = `test-${crypto.randomUUID()}`;
    const library = await freshLibrary(name);
    const email = await signIn(library);

    expect(await library.completeSignIn("made-up-token-made-up-token-made-up-token-1")).toEqual({
      status: "link-not-valid",
    });
    library.close();
    const reopened = await freshLibrary(name);

    expect(await reopened.checkAccount()).toEqual({ status: "signed-in", email });
  });

  it("isn't sent to something that isn't an email address", async () => {
    const library = await freshLibrary();

    expect(await library.requestSignInLink("not an address")).toEqual({
      status: "not-an-address",
    });
  });

  it("is sent to one address only so often", async () => {
    const library = await freshLibrary();
    const email = newAddress();
    // The test API allows 5 an hour (MAGIC_LINKS_PER_ADDRESS's default).
    for (let sent = 0; sent < 5; sent++) await library.requestSignInLink(email);

    expect(await library.requestSignInLink(email)).toEqual({ status: "rate-limited" });
  });

  it("can't be asked for when the API can't be reached", async () => {
    // Nothing listens on port 1.
    const library = await freshLibrary(undefined, { apiBase: "http://127.0.0.1:1/api/v1" });

    expect(await library.requestSignInLink(newAddress())).toEqual({ status: "failed" });
  });

  it("leaves the address it went to on this Device until sign-in, to send another", async () => {
    const name = `test-${crypto.randomUUID()}`;
    const library = await freshLibrary(name);
    const email = newAddress();
    expect(await library.signInAddress()).toBeNull();

    await library.requestSignInLink(email);
    library.close();
    const reopened = await freshLibrary(name);

    expect(await reopened.signInAddress()).toBe(email);
    await reopened.completeSignIn(await lastSignInToken(email));
    expect(await reopened.signInAddress()).toBeNull();
  });
});

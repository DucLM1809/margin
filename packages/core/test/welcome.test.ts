import { describe, expect, it } from "vitest";
import { fixture } from "./fixtures";
import { freshLibrary, importOne } from "./library-helper";

describe("Welcome", () => {
  it("is owed on the first launch of an install", async () => {
    const library = await freshLibrary();

    expect(await library.needsWelcome()).toBe(true);
  });

  it("is not owed again once shown, on this or a later launch", async () => {
    const name = `test-${crypto.randomUUID()}`;
    const first = await freshLibrary(name);

    await first.markWelcomed();

    expect(await first.needsWelcome()).toBe(false);
    first.close();
    const later = await freshLibrary(name);
    expect(await later.needsWelcome()).toBe(false);
  });

  it("is still owed on a later launch when it was never shown", async () => {
    const name = `test-${crypto.randomUUID()}`;
    (await freshLibrary(name)).close();

    expect(await (await freshLibrary(name)).needsWelcome()).toBe(true);
  });

  it("is not owed to a library that already has Books", async () => {
    const library = await freshLibrary();
    await importOne(library, await fixture("synthetic/no-cover.epub"));

    expect(await library.needsWelcome()).toBe(false);
  });

  it("is still owed when every Book in the library was removed before it was shown", async () => {
    const library = await freshLibrary();
    const book = await importOne(library, await fixture("synthetic/no-cover.epub"));
    await library.remove(book.id);

    expect(await library.needsWelcome()).toBe(true);
  });

  it("can be marked shown more than once", async () => {
    const library = await freshLibrary();

    await Promise.all([library.markWelcomed(), library.markWelcomed()]);

    expect(await library.needsWelcome()).toBe(false);
  });
});

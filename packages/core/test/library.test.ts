import { afterEach, describe, expect, it, vi } from "vitest";
import { openLibrary, type Library } from "../src/index";

const opened: Library[] = [];

async function freshLibrary(): Promise<Library> {
  const library = await openLibrary({ name: `test-${crypto.randomUUID()}` });
  opened.push(library);
  return library;
}

afterEach(async () => {
  await Promise.all(opened.splice(0).map((library) => library.destroy()));
  vi.restoreAllMocks();
});

describe("Library", () => {
  it("has no Books when first opened", async () => {
    const library = await freshLibrary();

    expect(await library.books()).toEqual([]);
  });

  it("asks the browser to keep its storage when first opened", async () => {
    const persist = vi.spyOn(navigator.storage, "persist").mockResolvedValue(true);
    vi.spyOn(navigator.storage, "persisted").mockResolvedValue(false);

    await freshLibrary();

    await vi.waitFor(() => expect(persist).toHaveBeenCalledOnce());
  });

  it("does not ask again once storage is already kept", async () => {
    const persist = vi.spyOn(navigator.storage, "persist").mockResolvedValue(true);
    const persisted = vi.spyOn(navigator.storage, "persisted").mockResolvedValue(true);

    await freshLibrary();
    await vi.waitFor(() => expect(persisted).toHaveBeenCalled());
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(persist).not.toHaveBeenCalled();
  });

  it("opens without waiting for the browser to answer the storage request", async () => {
    // Firefox answers persist() with a permission prompt; the library must not wait on it.
    vi.spyOn(navigator.storage, "persisted").mockResolvedValue(false);
    vi.spyOn(navigator.storage, "persist").mockReturnValue(new Promise(() => {}));

    const library = await freshLibrary();

    expect(await library.books()).toEqual([]);
  });
});

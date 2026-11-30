import { afterEach, vi } from "vitest";
import { openLibrary, type Library } from "../src/index";

const opened = new Map<string, Library[]>();

/**
 * A Library on its own empty database and OPFS directory, destroyed after the
 * test. Passing the name of one already opened reopens that library.
 */
export async function freshLibrary(name = `test-${crypto.randomUUID()}`): Promise<Library> {
  const library = await openLibrary({ name });
  opened.set(name, [...(opened.get(name) ?? []), library]);
  return library;
}

afterEach(async () => {
  const libraries = [...opened.values()];
  opened.clear();
  await Promise.all(
    libraries.map(async (instances) => {
      instances.forEach((library) => library.close());
      await instances.at(-1)?.destroy();
    }),
  );
  vi.restoreAllMocks();
});

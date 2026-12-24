import { describe, expect, it } from "vitest";
import { sharedSections } from "../../epub/src/sections";

/** One section that counts its loads and unloads; its first `failures` loads fail. */
function section({ failures = 0 } = {}) {
  const calls = { load: 0, unload: 0 };
  const [shared] = sharedSections({
    sections: [
      {
        id: "one",
        cfi: "/6/2",
        createDocument: () => Promise.reject(new Error("Not asked for")),
        load() {
          calls.load++;
          return calls.load <= failures
            ? Promise.reject(new Error("Not read"))
            : Promise.resolve(`blob:${calls.load}`);
        },
        unload() {
          calls.unload++;
        },
      },
    ],
  });
  if (!shared) throw new Error("No section");
  return { shared, calls };
}

describe("A Book's section shown twice at once", () => {
  it("is loaded once, and let go only by the last one showing it", async () => {
    const { shared, calls } = section();

    expect(await Promise.all([shared.load(), shared.load()])).toEqual(["blob:1", "blob:1"]);
    shared.unload();
    expect(calls).toEqual({ load: 1, unload: 0 });
    shared.unload();
    expect(calls).toEqual({ load: 1, unload: 1 });

    expect(await shared.load()).toBe("blob:2");
  });

  it("is read again after a load that failed", async () => {
    const { shared, calls } = section({ failures: 1 });

    await expect(shared.load()).rejects.toThrow("Not read");
    expect(await shared.load()).toBe("blob:2");
    shared.unload();
    // Let go after the failed load, then again here.
    expect(calls).toEqual({ load: 2, unload: 2 });
  });
});

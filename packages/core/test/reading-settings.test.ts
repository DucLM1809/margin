import { Dexie } from "dexie";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { SYNCED_PAGE_TURN_STYLES } from "../src/api";
import {
  changedReadingSettings,
  DEFAULT_READING_SETTINGS,
  LINE_SPACINGS,
  MARGINS,
  PAGE_TURN_STYLES,
  READER_THEMES,
  TEXT_SIZES,
  TYPEFACES,
  lineHeightOf,
  marginWidthOf,
  type ReadingSettings,
} from "../src/index";
import { freshLibrary } from "./library-helper";

const CHANGED: ReadingSettings = {
  textSize: 22,
  typeface: "atkinson",
  theme: "night",
  lineSpacing: "airy",
  margins: "wide",
  pageTurn: "none",
};

describe("Reading settings", () => {
  it("offer exactly the choices the Text & theme sheet lists", () => {
    expect(TEXT_SIZES).toEqual([15, 16, 17, 18, 20, 22, 24]);
    expect(TYPEFACES).toEqual(["literata", "source-serif", "atkinson"]);
    expect(READER_THEMES).toEqual(["day", "paper", "night"]);
    expect(LINE_SPACINGS).toEqual(["compact", "normal", "airy"]);
    expect(MARGINS).toEqual(["narrow", "normal", "wide"]);
    expect(PAGE_TURN_STYLES).toEqual(["fade", "none"]);
  });

  it("offer the page-turn styles Sync carries, but Curl, which Sync takes first (#164)", () => {
    expect(SYNCED_PAGE_TURN_STYLES).toEqual([...PAGE_TURN_STYLES, "curl"]);
  });

  it("turn line spacing and margins into line heights and widths", () => {
    expect(LINE_SPACINGS.map(lineHeightOf)).toEqual([1.42, 1.6, 1.85]);
    expect(MARGINS.map(marginWidthOf)).toEqual([16, 26, 40]);
  });

  it("start at 18 px Literata on Paper, Normal spacing and margins, Fade", async () => {
    const library = await freshLibrary();

    expect(await library.readingSettings()).toEqual({
      textSize: 18,
      typeface: "literata",
      theme: "paper",
      lineSpacing: "normal",
      margins: "normal",
      pageTurn: "fade",
    });
    expect(DEFAULT_READING_SETTINGS).toEqual(await library.readingSettings());
  });

  it("are read back as saved", async () => {
    const library = await freshLibrary();

    await library.saveReadingSettings(CHANGED);

    expect(await library.readingSettings()).toEqual(CHANGED);
  });

  it("persist when the library is opened again", async () => {
    const name = `test-${crypto.randomUUID()}`;
    const first = await freshLibrary(name);
    await first.saveReadingSettings(CHANGED);
    first.close();

    const again = await freshLibrary(name);

    expect(await again.readingSettings()).toEqual(CHANGED);
  });

  it("change only the settings given, the rest staying as they were", async () => {
    const library = await freshLibrary();
    await library.saveReadingSettings(CHANGED);

    await library.saveReadingSettings({ textSize: 16 });
    await library.saveReadingSettings({ theme: "day" });

    expect(await library.readingSettings()).toEqual({ ...CHANGED, textSize: 16, theme: "day" });
  });

  it("tell which settings one set changes from another", () => {
    expect(
      changedReadingSettings({
        from: DEFAULT_READING_SETTINGS,
        to: { ...DEFAULT_READING_SETTINGS, theme: "night", margins: "wide" },
      }),
    ).toEqual({ theme: "night", margins: "wide" });
    expect(
      changedReadingSettings({ from: DEFAULT_READING_SETTINGS, to: DEFAULT_READING_SETTINGS }),
    ).toEqual({});
  });

  it("keep the last of several quick saves", async () => {
    const library = await freshLibrary();

    void library.saveReadingSettings({ ...CHANGED, textSize: 15 });
    void library.saveReadingSettings({ ...CHANGED, textSize: 16 });
    void library.saveReadingSettings(CHANGED);

    expect(await library.readingSettings()).toEqual(CHANGED);
  });

  it("fall back to the default for any stored value Margin doesn't know", async () => {
    const name = `test-${crypto.randomUUID()}`;
    const library = await freshLibrary(name);
    await library.saveReadingSettings(CHANGED);
    library.close();
    await overwriteStored({
      name,
      key: "reading",
      value: { textSize: 19, lineSpacing: 2, margins: "wide" },
    });
    await overwriteStored({
      name,
      key: "sharedReading",
      value: {
        theme: { value: "night", change: { at: 1, madeOn: { kind: "this-device" } } },
        typeface: { value: "comic-sans", change: { at: 1, madeOn: { kind: "this-device" } } },
        pageTurn: "curl",
      },
    });

    const again = await freshLibrary(name);

    expect(await again.readingSettings()).toEqual({
      ...DEFAULT_READING_SETTINGS,
      theme: "night",
      margins: "wide",
    });
  });

  it("show a page-turn style this Device doesn't know as Fade, and keep it as stored", async () => {
    const name = `test-${crypto.randomUUID()}`;
    (await freshLibrary(name)).close();
    const pageTurn = {
      value: "curl",
      change: { at: 1, madeOn: { kind: "other-device", deviceId: crypto.randomUUID() } },
    };
    await overwriteStored({ name, key: "sharedReading", value: { pageTurn } });

    const again = await freshLibrary(name);
    expect((await again.readingSettings()).pageTurn).toBe("fade");
    await again.saveReadingSettings({ textSize: 22, theme: "night" });

    expect(await again.readingSettings()).toMatchObject({ theme: "night", pageTurn: "fade" });
    expect(await again.pendingChanges()).toMatchObject([{ id: "theme" }]);
    again.close();
    expect(await storedValue({ name, key: "sharedReading" })).toMatchObject({ pageTurn });
  });

  it("record a change to the theme, typeface or page-turn style as waiting to sync, one per setting", async () => {
    const library = await freshLibrary();

    await library.saveReadingSettings({ ...DEFAULT_READING_SETTINGS, theme: "night" });
    await library.saveReadingSettings({
      ...DEFAULT_READING_SETTINGS,
      theme: "night",
      typeface: "atkinson",
      pageTurn: "none",
    });

    expect(await library.pendingChanges()).toMatchObject([
      { entity: "readingSetting", id: "theme", kind: "put" },
      { entity: "readingSetting", id: "typeface", kind: "put" },
      { entity: "readingSetting", id: "pageTurn", kind: "put" },
    ]);
  });

  it("don't wait to sync a change to text size, line spacing or margins: they belong to this Device", async () => {
    const library = await freshLibrary();

    await library.saveReadingSettings({
      ...DEFAULT_READING_SETTINGS,
      textSize: 24,
      lineSpacing: "compact",
      margins: "narrow",
    });

    expect(await library.pendingChanges()).toEqual([]);
  });
});

/** Replace a stored setting with raw data, as an older or damaged copy might hold. */
async function overwriteStored({
  name,
  key,
  value,
}: {
  name: string;
  key: string;
  value: unknown;
}): Promise<void> {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(name);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("open failed"));
  });
  try {
    await new Promise<void>((resolve, reject) => {
      const transaction = db.transaction("settings", "readwrite");
      transaction.objectStore("settings").put({ key, value });
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error ?? new Error("write failed"));
    });
  } finally {
    db.close();
  }
}

/** A stored setting's raw data. */
async function storedValue({ name, key }: { name: string; key: string }): Promise<unknown> {
  const db = await new Dexie(name).open();
  const stored: unknown = await db.table("settings").get(key);
  db.close();
  return z.object({ value: z.unknown() }).parse(stored).value;
}

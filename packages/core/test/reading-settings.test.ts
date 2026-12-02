import { describe, expect, it } from "vitest";
import {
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
    await overwriteStored(name, {
      textSize: 19,
      typeface: "comic-sans",
      theme: "night",
      lineSpacing: 2,
      pageTurn: "curl",
    });

    const again = await freshLibrary(name);

    expect(await again.readingSettings()).toEqual({
      ...DEFAULT_READING_SETTINGS,
      theme: "night",
    });
  });
});

/** Replace the stored Reading settings with raw data, as an older or damaged copy might hold. */
async function overwriteStored(name: string, value: unknown): Promise<void> {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(name);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("open failed"));
  });
  try {
    await new Promise<void>((resolve, reject) => {
      const transaction = db.transaction("settings", "readwrite");
      transaction.objectStore("settings").put({ key: "reading", value });
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error ?? new Error("write failed"));
    });
  } finally {
    db.close();
  }
}

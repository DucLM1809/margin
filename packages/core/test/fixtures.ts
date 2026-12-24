// Real EPUBs from fixtures/epub, and PDFs from fixtures/pdf (see their READMEs for sources and licences).
import studyInScarlet from "../../../fixtures/epub/arthur-conan-doyle_a-study-in-scarlet.epub?url";
import gutenbergSherlockHolmes from "../../../fixtures/epub/gutenberg-1661_the-adventures-of-sherlock-holmes.epub?url";
import gutenbergFrankenstein from "../../../fixtures/epub/gutenberg-84_frankenstein.epub?url";
import timeMachine from "../../../fixtures/epub/h-g-wells_the-time-machine.epub?url";
import prideAndPrejudice from "../../../fixtures/epub/jane-austen_pride-and-prejudice.epub?url";
import conradShortFiction from "../../../fixtures/epub/joseph-conrad_short-fiction.epub?url";
import theAwakening from "../../../fixtures/epub/kate-chopin_the-awakening.epub?url";
import frankenstein from "../../../fixtures/epub/mary-shelley_frankenstein.epub?url";
import earnest from "../../../fixtures/epub/oscar-wilde_the-importance-of-being-earnest.epub?url";
import jekyllAndHyde from "../../../fixtures/epub/robert-louis-stevenson_the-strange-case-of-dr-jekyll-and-mr-hyde.epub?url";
// Synthetic files made for Margin's tests (see the README's Synthetic table).
import damaged from "../../../fixtures/epub/synthetic/damaged.epub?url";
import drm from "../../../fixtures/epub/synthetic/drm.epub?url";
import fixedLayout from "../../../fixtures/epub/synthetic/fixed-layout.epub?url";
import noCoverRenamedCopy from "../../../fixtures/epub/synthetic/no-cover-renamed-copy.epub?url";
import noCover from "../../../fixtures/epub/synthetic/no-cover.epub?url";
import notAnEpub from "../../../fixtures/epub/synthetic/not-an-epub.txt?url";
import lockedPdf from "../../../fixtures/pdf/locked.pdf?url";
import mostlyScannedPdf from "../../../fixtures/pdf/mostly-scanned.pdf?url";
import partlyScannedPdf from "../../../fixtures/pdf/partly-scanned.pdf?url";
import japanesePdf from "../../../fixtures/pdf/synthetic/japanese.pdf?url";
import textWithOutlinePdf from "../../../fixtures/pdf/text-with-outline.pdf?url";
import textWithoutOutlinePdf from "../../../fixtures/pdf/text-without-outline.pdf?url";

const urls = {
  "arthur-conan-doyle_a-study-in-scarlet.epub": studyInScarlet,
  "gutenberg-1661_the-adventures-of-sherlock-holmes.epub": gutenbergSherlockHolmes,
  "gutenberg-84_frankenstein.epub": gutenbergFrankenstein,
  "h-g-wells_the-time-machine.epub": timeMachine,
  "jane-austen_pride-and-prejudice.epub": prideAndPrejudice,
  "joseph-conrad_short-fiction.epub": conradShortFiction,
  "kate-chopin_the-awakening.epub": theAwakening,
  "mary-shelley_frankenstein.epub": frankenstein,
  "oscar-wilde_the-importance-of-being-earnest.epub": earnest,
  "robert-louis-stevenson_the-strange-case-of-dr-jekyll-and-mr-hyde.epub": jekyllAndHyde,
  "synthetic/damaged.epub": damaged,
  "synthetic/drm.epub": drm,
  "synthetic/fixed-layout.epub": fixedLayout,
  "synthetic/no-cover-renamed-copy.epub": noCoverRenamedCopy,
  "synthetic/no-cover.epub": noCover,
  "synthetic/not-an-epub.txt": notAnEpub,
  "locked.pdf": lockedPdf,
  "mostly-scanned.pdf": mostlyScannedPdf,
  "partly-scanned.pdf": partlyScannedPdf,
  "synthetic/japanese.pdf": japanesePdf,
  "text-with-outline.pdf": textWithOutlinePdf,
  "text-without-outline.pdf": textWithoutOutlinePdf,
} as const;

const TYPES: Record<string, string> = { epub: "application/epub+zip", pdf: "application/pdf" };

export type FixtureName = keyof typeof urls;

/** Load a fixture as the File a picker would hand the app, named as on disk. */
export async function fixture(name: FixtureName): Promise<File> {
  const response = await fetch(urls[name]);
  if (!response.ok) throw new Error(`Fixture ${name}: ${response.status}`);
  const filename = name.split("/").at(-1) ?? name;
  const type = TYPES[filename.split(".").at(-1) ?? ""] ?? "text/plain";
  return new File([await response.blob()], filename, { type });
}

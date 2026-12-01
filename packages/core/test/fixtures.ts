// Real EPUBs from fixtures/epub (see its README for sources and licences).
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
} as const;

export type FixtureName = keyof typeof urls;

/** Load a fixture EPUB as the File a picker would hand the app. */
export async function fixture(name: FixtureName): Promise<File> {
  const response = await fetch(urls[name]);
  if (!response.ok) throw new Error(`Fixture ${name}: ${response.status}`);
  return new File([await response.blob()], name, { type: "application/epub+zip" });
}

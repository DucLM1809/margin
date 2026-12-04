# Fixture EPUBs

Real, freely redistributable EPUBs that the Library tests (`packages/core/test`) and the
Playwright tests (`apps/web/e2e`) import. Files are committed unchanged, as downloaded on
30 November 2026; their SHA-256 hashes are asserted in `packages/core/test/import.test.ts`,
so replacing a file means updating its expected values there.

Those expected values are worked out apart from Margin's code, so a bug can't confirm itself:

- title, author and language from the file's OPF, and chapter count from its nav document or NCX;
- the content hash with `shasum -a 256`;
- Page count and chapter start Pages with a throwaway script (Python's `zipfile` and
  `ElementTree`) that applies the "What counts as a character" rules in
  `docs/adr/0002-pages-are-fixed-character-positions.md`. It totals each spine document's
  counted characters, plus the characters before a chapter's anchor element when the chapter
  starts mid-document, then turns each total into a Page number.

## Standard Ebooks

Downloaded from [standardebooks.org](https://standardebooks.org). Each file's `dc:rights`
states that the source text and artwork are believed to be in the United States public
domain and that Standard Ebooks' own contributions are dedicated to the public domain under
[CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/).

| File                                                                    | Book                                         | Source                                                                                             |
| ----------------------------------------------------------------------- | -------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| `arthur-conan-doyle_a-study-in-scarlet.epub`                            | A Study in Scarlet, Arthur Conan Doyle       | https://standardebooks.org/ebooks/arthur-conan-doyle/a-study-in-scarlet                            |
| `h-g-wells_the-time-machine.epub`                                       | The Time Machine, H. G. Wells                | https://standardebooks.org/ebooks/h-g-wells/the-time-machine                                       |
| `jane-austen_pride-and-prejudice.epub`                                  | Pride and Prejudice, Jane Austen             | https://standardebooks.org/ebooks/jane-austen/pride-and-prejudice                                  |
| `joseph-conrad_short-fiction.epub`                                      | Short Fiction, Joseph Conrad (1.5 MB)        | https://standardebooks.org/ebooks/joseph-conrad/short-fiction                                      |
| `kate-chopin_the-awakening.epub`                                        | The Awakening, Kate Chopin                   | https://standardebooks.org/ebooks/kate-chopin/the-awakening                                        |
| `mary-shelley_frankenstein.epub`                                        | Frankenstein, Mary Shelley                   | https://standardebooks.org/ebooks/mary-shelley/frankenstein                                        |
| `oscar-wilde_the-importance-of-being-earnest.epub`                      | The Importance of Being Earnest, Oscar Wilde | https://standardebooks.org/ebooks/oscar-wilde/the-importance-of-being-earnest                      |
| `robert-louis-stevenson_the-strange-case-of-dr-jekyll-and-mr-hyde.epub` | Dr. Jekyll and Mr. Hyde, R. L. Stevenson     | https://standardebooks.org/ebooks/robert-louis-stevenson/the-strange-case-of-dr-jekyll-and-mr-hyde |

## Project Gutenberg

Messier, machine-made EPUB 2 files: NCX navigation, a cover found only through the legacy
`<meta name="cover">`, and front matter split into odd sections. Each is public domain in the
United States (`dc:rights`: "Public domain in the USA."), and each file carries the Project
Gutenberg License, which allows redistribution of the unchanged file with that licence
included. Downloaded unchanged from the official Project Gutenberg mirrors
(gutenberg.pglaf.org, gutenberg.nabasny.com).

| File                                                    | Book                                                                                 | Source                                |
| ------------------------------------------------------- | ------------------------------------------------------------------------------------ | ------------------------------------- |
| `gutenberg-84_frankenstein.epub`                        | Frankenstein; or, The modern Prometheus (another edition of the Standard Ebooks one) | https://www.gutenberg.org/ebooks/84   |
| `gutenberg-1661_the-adventures-of-sherlock-holmes.epub` | The Adventures of Sherlock Holmes, Arthur Conan Doyle (nested NCX)                   | https://www.gutenberg.org/ebooks/1661 |

## Synthetic

Made for Margin's tests and dedicated to the public domain under CC0. The bad files for the
import queue were made with a throwaway Node script using `fflate`.

| File                                   | What it is                                                                                                                                                                                                               |
| -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `synthetic/no-cover.epub`              | A two-chapter EPUB 3 with no cover image (Generated cover)                                                                                                                                                               |
| `synthetic/numbered-lines.epub`        | Three chapters of 150 paragraphs each, `<p id="line-N">Line N. The quick brown fox jumps over the lazy dog.</p>`, so a test can tell which text is on a Screen. 24,219 counted characters: 24 Pages, chapter 2 on Page 8 |
| `synthetic/hostile.epub`               | One chapter that tries to run script (inline, an `onerror` handler and a manifest `.js` file) and to load a stylesheet, images and a link from `remote.margin.test`; the reader must block all of it                     |
| `synthetic/styled-text.epub`           | One chapter whose own stylesheet sets a font on its paragraphs (a Calibre-style class), on a span inside one, and on `code`, so a test can check the chosen typeface wins over the book's and code stays monospace       |
| `synthetic/drm.epub`                   | One chapter listed in `META-INF/encryption.xml` under AES-128-CBC, as a store's DRM would list it; its bytes are noise. Import fails as DRM                                                                              |
| `synthetic/damaged.epub`               | The first half of `no-cover.epub`: it starts like a zip but has no directory of entries. Import fails as damaged                                                                                                         |
| `synthetic/fixed-layout.epub`          | A one-chapter EPUB 3 with `rendition:layout` set to `pre-paginated`, like a picture book. Import fails as fixed-layout                                                                                                   |
| `synthetic/no-cover-renamed-copy.epub` | The same bytes as `no-cover.epub` under another name. Importing both fails the second as a duplicate                                                                                                                     |
| `synthetic/not-an-epub.txt`            | A plain text file. The drop zone leaves it out; imported directly it fails as not an EPUB                                                                                                                                |

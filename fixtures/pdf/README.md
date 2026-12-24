# Fixture PDFs

PDFs that the Library tests (`packages/core/test/import-pdf.test.ts`) and the Playwright tests
(`apps/web/e2e/import.spec.ts`) import. Made for Margin on 24 December 2026 with a throwaway
Python script (`reportlab`, then `pypdf`) and dedicated to the public domain under
[CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/). The prose is Mary Shelley's
_Frankenstein_ (1818, public domain).

Their expected values are worked out apart from Margin's code and from pdf.js, so a bug can't
confirm itself. Replacing a file means updating them in `import-pdf.test.ts`:

- title, author, language, Page count, outline entries with their Pages, and which Pages have
  text, with `pypdf`;
- that `locked.pdf` doesn't open without its password, with PDFium (`pypdfium2`);
- the content hash with `shasum -a 256`.

| File                       | What it is                                                                                                                                                 |
| -------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `text-with-outline.pdf`    | 15 A5 pages of text with a title, author, language (en-GB) and a nested outline of 6 entries. Page 1 is a dark green title page, so a drawn cover shows it |
| `text-without-outline.pdf` | 3 pages of text with no metadata and no outline: its title falls back to the file name                                                                     |
| `mostly-scanned.pdf`       | 3 pages, 2 of them only a picture of text. More than half have no text, so Import fails as a scan                                                          |
| `partly-scanned.pdf`       | 4 pages, 2 of them only a picture of text. Half isn't more than half, so it is accepted                                                                    |
| `locked.pdf`               | 1 page, encrypted with AES-256; it needs the password `margin` to open. Import fails as locked                                                             |
| `synthetic/scripted.pdf`   | 1 page whose open action is JavaScript (`app.alert`, and setting the title). Nothing may run it                                                            |
| `synthetic/japanese.pdf`   | 1 page in a CJK font that isn't embedded, its text readable only through the predefined character map `UniJIS-UCS2-H`                                      |

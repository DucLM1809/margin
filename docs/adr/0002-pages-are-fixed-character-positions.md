# A Page is a fixed 1,024-character position, not a Screen

EPUBs have no fixed pages, and what fits on a Screen changes with text size, typeface, spacing, margins and device. We define a Page as every 1,024 characters of a Book's text (a Readium-style positions list), so "Page 4 of 318" names the same place on every Device and at every setting, and Bookmarks, export and Sync can cite it. The cost: a Page turn moves one Screen, which can span less than one Page at large text sizes or more than one at small sizes, so the Page shown in the footer (the Page of the first character on the Screen) does not always change by exactly one. Reading positions themselves are stored as CFIs; Pages are labels computed from them.

## What counts as a character

Every engine that numbers Pages (the web app now, the Expo app later) must count the same way, or Page labels, Bookmarks and Sync disagree between Devices. Characters are counted over each spine document's body, in spine order, continuously across documents (a Page can span two), in UTF-16 code units:

- Text inside `script`, `style`, `noscript` and `template` counts nothing.
- Invisible characters (soft hyphen U+00AD, zero-width space/joiners U+200B–U+200D, word joiner U+2060, U+FEFF) count nothing.
- Whitespace-only text nodes (markup indentation between elements) count nothing.
- Within the remaining text, each run of whitespace counts as one character, and whitespace at the start or end of a document counts nothing.

Page _n_ starts at character (n − 1) × 1,024; a Book always has at least one Page. A chapter starts on the Page holding its first counted character. The reference implementation is `packages/epub/src/positions.ts`.

## PDF Books

A PDF already has fixed pages, so a PDF Book's Page is its own page, numbered from 1 in file order; printed page labels ("iv", "203") are ignored. Positions inside a PDF are PDF locations (a Page and a character offset in its text layer), not CFIs. The 1,024-character rule above applies to EPUB Books only.

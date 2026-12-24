# PDF Books render with pdf.js, scripting off, loaded only when a PDF is imported or opened

PDF Books keep their fixed layout: we show each PDF page as it is (one page per Screen, two in a Spread) rather than extracting and reflowing the text, which breaks figures, tables and columns too often. We render with Mozilla's pdf.js, with PDF JavaScript and `eval` disabled, so ADR-0003's rule (Book content runs no script) holds for PDFs too; the text layer drives Search, selection and Highlights the same overlay way ADR-0004 does for EPUB. pdf.js is loaded only when a PDF is imported or a PDF Book opens, so EPUB-only readers never download it. pdf.js 6.5 contains no `eval` and has no option for it (`isEvalSupported` is gone); the Content-Security-Policy that `apps/web/vercel.json` sends with the worker's file makes the browser refuse it there, whatever a later version does. We chose it over PDFium compiled to WebAssembly (larger, less mature in browsers) and handing PDFs to the platform viewer (no Highlights, no Page turns, no Sync of positions).

## Consequences

- Typeface, text size, line spacing and margins don't apply to PDF Books and are hidden while one is open; zoom replaces them. Night inverts the page and re-inverts images.
- Only PDFs with a text layer import; a scan fails Import rather than becoming a Book with no Search or Highlights.
- Older Devices must tolerate PDF Books and new Page-turn styles before either ships: a Book of unknown kind shows "Update Margin to open this Book", and an unknown setting value reads as Fade.
- Zoom (#158) goes from fitted to four times that, by pinch, trackpad pinch, Ctrl with the wheel, or the plus, minus and 0 keys; Ctrl or Cmd with those keys stays the browser's own zoom. A pinch over a PDF's page no longer zooms the window, as it still does over an EPUB. The Screen is scaled at once and its Pages are drawn again when the zoom rests, on canvases no larger than iOS Safari allows.

/** English message catalog. Every visible string in the app comes from here. */
export const en = {
  "app.name": "Margin",
  "app.description": "Your books, read your way, with room in the margin.",
  "splash.tagline": "with room in the margin",
  "splash.status": "Opening your library",
  "nav.main": "Main",
  "nav.library": "Library",
  "library.title": "Library",
  "library.empty.subtitle": "No books yet",
  "library.empty.dropTitle": "Drop .epub files here",
  "library.empty.dropBody":
    "Your books stay on this device, and Margin opens them with no network.",
  "library.empty.chooseFiles": "Choose files",
  "library.empty.footnote": "Works with DRM-free EPUB 2 and EPUB 3.",
  "library.books": "Books",
  "library.import.adding": "Adding your book…",
  "library.import.failed": "Margin couldn’t open {file}.",
  "library.import.duplicate": "Already in your library.",
  "book.status.new": "New",
  "reader.back": "Back to library",
  "reader.contents": "Contents",
  "reader.textAndTheme": "Text and theme",
  "reader.previous": "Previous screen",
  "reader.next": "Next screen",
  "reader.showControls": "Show reader controls",
  "reader.hideControls": "Hide reader controls",
  "reader.opening": "Opening your book…",
  "reader.page": "Page {page} of {pageCount}",
  "reader.chapterPage": "{page} of {pageCount} in chapter",
  "reader.share": "{percent} of book",
  "bookError.title": "Margin can’t open this book",
  "bookError.notFound": "It isn’t in your library.",
  "bookError.missingFile":
    "Its file is no longer on this device. Import the EPUB again to keep reading.",
  "bookError.damaged": "Its file is damaged, so Margin can’t lay out its pages.",
} as const;

export type MessageKey = keyof typeof en;

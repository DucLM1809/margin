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
} as const;

export type MessageKey = keyof typeof en;

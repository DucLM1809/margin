import type { EPUB, Section } from "foliate-js/epub.js";

/**
 * A Book's sections for several paginators to show at once: each stays loaded
 * until the last one showing it lets it go. foliate-js counts only some of
 * those loads itself, and would take a section's images away early.
 */
export function sharedSections({ sections }: Pick<EPUB, "sections">): Section[] {
  // One load at a time: two sections loading together miscount the files they share.
  let lastLoad: Promise<unknown> = Promise.resolve();
  return sections.map((section) => {
    let users = 0;
    let loaded: Promise<string> | null = null;
    const release = () => {
      if (users === 0 || --users > 0) return;
      loaded = null;
      section.unload();
    };
    return {
      ...section,
      load() {
        users++;
        if (!loaded) {
          loaded = lastLoad.then(() => section.load());
          lastLoad = loaded.catch(() => {});
        }
        return loaded.catch((error: unknown) => {
          release();
          throw error;
        });
      },
      unload: release,
    };
  });
}

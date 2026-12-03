import type { Bookmark, Chapter } from "@margin/core";
import { cn } from "@margin/ui";
import { t } from "../i18n/t";
import { Sheet, type SheetPlacement } from "./sheet";

const ROW =
  "flex min-h-11 w-full items-baseline gap-3 rounded-lg px-2 py-2 text-left text-ink hover:bg-hover";
const SECTION_TITLE = "m-0 mt-2 mb-1 px-2 text-[13px] font-bold tracking-wide text-ink-2";

/**
 * The contents sheet: the Book's chapters with their start Pages, the current
 * one marked Reading, then its Bookmarks. Choosing either jumps there. A side
 * panel left of the page frame on wide windows, a bottom sheet below that.
 */
export function ContentsSheet({
  id,
  placement,
  chapters,
  currentChapter,
  bookmarks,
  onGoTo,
  onClose,
}: {
  id: string;
  placement: Extract<SheetPlacement, "side" | "bottom">;
  chapters: readonly Chapter[];
  /** Number of the chapter the Screen is in (from 1), or null before the first. */
  currentChapter: number | null;
  bookmarks: readonly Bookmark[];
  /** Show the Screen holding this CFI. */
  onGoTo: (cfi: string) => void;
  onClose: () => void;
}) {
  return (
    <Sheet
      id={id}
      placement={placement}
      title={t("reader.contents")}
      closeLabel={t("contents.close")}
      initialFocus="[aria-current='true']"
      onClose={onClose}
    >
      <section aria-labelledby={`${id}-chapters`}>
        <h3 id={`${id}-chapters`} className={SECTION_TITLE}>
          {t("contents.chapters")}
        </h3>
        {chapters.length === 0 ? (
          <p className="m-0 px-2 py-2 text-sm text-ink-2">{t("contents.noChapters")}</p>
        ) : (
          <ol className="m-0 list-none p-0">
            {chapters.map((chapter, index) => {
              const current = index + 1 === currentChapter;
              return (
                <li key={`${index}-${chapter.start}`}>
                  <button
                    type="button"
                    aria-current={current ? "true" : undefined}
                    className={cn(ROW, current && "font-semibold")}
                    style={{ paddingInlineStart: `${8 + Math.min(chapter.depth, 3) * 16}px` }}
                    onClick={() => onGoTo(chapter.start)}
                  >
                    <span className="min-w-0 flex-1">
                      {chapter.title || t("contents.untitled")}
                    </span>
                    {current ? (
                      <span className="rounded-chip bg-reader-accent px-2 py-0.5 text-xs font-bold text-reader-on-accent">
                        {t("contents.reading")}
                      </span>
                    ) : null}
                    <span className="shrink-0 text-sm text-ink-2 tabular-nums">
                      {t("contents.page", { page: chapter.page })}
                    </span>
                  </button>
                </li>
              );
            })}
          </ol>
        )}
      </section>

      <section aria-labelledby={`${id}-bookmarks`} className="mt-4 border-t border-line pt-2">
        <h3 id={`${id}-bookmarks`} className={SECTION_TITLE}>
          {t("contents.bookmarks")}
        </h3>
        {bookmarks.length === 0 ? (
          <p className="m-0 px-2 py-2 font-hand text-[21px] leading-[1.3] text-ink-2">
            {t("contents.noBookmarks")}
          </p>
        ) : (
          <ol className="m-0 list-none p-0">
            {bookmarks.map((bookmark) => (
              <li key={bookmark.id}>
                <button
                  type="button"
                  className={cn(ROW, "flex-col items-start gap-0.5")}
                  onClick={() => onGoTo(bookmark.cfi)}
                >
                  <span className="text-sm font-semibold tabular-nums">
                    {t("contents.page", { page: bookmark.page })}
                  </span>
                  <span className="line-clamp-2 text-sm text-ink-2">{bookmark.snippet}</span>
                </button>
              </li>
            ))}
          </ol>
        )}
      </section>
    </Sheet>
  );
}

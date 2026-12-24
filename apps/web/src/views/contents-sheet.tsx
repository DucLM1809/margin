import type { Book, Bookmark, ContentsEntry } from "@margin/core";
import { BottomSheet, cn } from "@margin/ui";
import { useEffect, useRef, useState } from "react";
import { t, tPlural } from "../i18n/t";
import { Cover } from "./cover";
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
  onGoToChapter,
  onGoToBookmark,
  onClose,
}: {
  id: string;
  placement: Extract<SheetPlacement, "side" | "bottom">;
  chapters: readonly ContentsEntry[];
  /** Number of the chapter the Screen is in (from 1), or null before the first. */
  currentChapter: number | null;
  bookmarks: readonly Bookmark[];
  /** Show the Screen a chapter (by its number, from 1) starts on. */
  onGoToChapter: (chapter: number) => void;
  /** Show the Screen holding a Bookmark. */
  onGoToBookmark: (bookmark: Bookmark) => void;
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
                <li key={`${index}-${chapter.page}`}>
                  <button
                    type="button"
                    aria-current={current ? "true" : undefined}
                    className={cn(ROW, current && "font-semibold")}
                    style={{ paddingInlineStart: `${8 + Math.min(chapter.depth, 3) * 16}px` }}
                    onClick={() => onGoToChapter(index + 1)}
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
                  onClick={() => onGoToBookmark(bookmark)}
                >
                  <span className="text-sm font-semibold tabular-nums">
                    {t("contents.page", { page: bookmark.page })}
                  </span>
                  {bookmark.snippet ? (
                    <span className="line-clamp-2 text-sm text-ink-2">{bookmark.snippet}</span>
                  ) : null}
                </button>
              </li>
            ))}
          </ol>
        )}
      </section>
    </Sheet>
  );
}

/** What the phone contents sheet lists: the Book's chapters or its Bookmarks. */
type ContentsTab = "chapters" | "bookmarks";

const TABS: readonly { tab: ContentsTab; label: () => string }[] = [
  { tab: "chapters", label: () => t("contents.chapters") },
  { tab: "bookmarks", label: () => t("contents.bookmarks") },
];

const PHONE_ROW =
  "flex w-full items-center gap-2.5 border-0 border-b border-solid border-line bg-transparent px-1 text-left text-ink hover:bg-hover";

/**
 * ReaderToc: the phone's contents sheet. The Book's cover, title, author and
 * chapter count head it; Contents lists the chapters with their start Pages,
 * the current one marked Reading, and Bookmarks the Bookmarks (or that there
 * are none). Choosing either jumps there.
 */
export function PhoneContentsSheet({
  id,
  book,
  chapters,
  currentChapter,
  bookmarks,
  chapterOf,
  onGoToChapter,
  onGoToBookmark,
  onClose,
}: {
  id: string;
  book: Book;
  chapters: readonly ContentsEntry[];
  /** Number of the chapter the Screen is in (from 1), or null before the first. */
  currentChapter: number | null;
  bookmarks: readonly Bookmark[];
  /** Title of the chapter a Bookmark is in, or null before the first. */
  chapterOf: (bookmark: Bookmark) => string | null;
  /** Show the Screen a chapter (by its number, from 1) starts on. */
  onGoToChapter: (chapter: number) => void;
  /** Show the Screen holding a Bookmark. */
  onGoToBookmark: (bookmark: Bookmark) => void;
  onClose: () => void;
}) {
  const [tab, setTab] = useState<ContentsTab>("chapters");
  const list = useRef<HTMLElement>(null);
  const chapterCount = tPlural(
    { key: "contents.chapterCount", count: chapters.length },
    {
      count: chapters.length,
    },
  );

  // Opening focuses the current chapter, as on wide windows, scrolled into view.
  useEffect(() => {
    const current = list.current?.querySelector<HTMLElement>("[aria-current='true']");
    current?.focus();
    current?.scrollIntoView({ block: "center", behavior: "instant" });
  }, []);

  return (
    <BottomSheet
      id={id}
      label={t("reader.contents")}
      title={book.title}
      detail={
        book.author
          ? t("contents.byline", { author: book.author, chapters: chapterCount })
          : chapterCount
      }
      lead={
        <div aria-hidden="true" className="w-[46px] shrink-0 -rotate-4">
          <Cover book={book} />
        </div>
      }
      closeLabel={t("contents.close")}
      onClose={onClose}
      className="h-[min(664px,85dvh)]"
    >
      <div
        role="group"
        aria-label={t("contents.show")}
        className="mt-2 grid grid-cols-2 gap-1 rounded-xl bg-paper-2 p-[3px]"
      >
        {TABS.map(({ tab: option, label }) => (
          <button
            key={option}
            type="button"
            aria-pressed={tab === option}
            className={cn(
              "h-11 rounded-[9px] text-[15px] font-semibold",
              tab === option ? "bg-ink text-on-ink" : "bg-transparent text-ink hover:bg-hover",
            )}
            onClick={() => setTab(option)}
          >
            {label()}
          </button>
        ))}
      </div>
      <section
        ref={list}
        aria-label={t(tab === "chapters" ? "contents.chapters" : "contents.bookmarks")}
        className="mt-4"
      >
        {tab === "chapters" ? (
          chapters.length === 0 ? (
            <p className="m-0 px-1 py-2 text-sm text-ink-2">{t("contents.noChapters")}</p>
          ) : (
            <ol className="m-0 list-none p-0">
              {chapters.map((chapter, index) => {
                const current = index + 1 === currentChapter;
                return (
                  <li key={`${index}-${chapter.page}`}>
                    <button
                      type="button"
                      aria-current={current ? "true" : undefined}
                      className={cn(PHONE_ROW, "min-h-[54px] text-base")}
                      style={{ paddingInlineStart: `${4 + Math.min(chapter.depth, 3) * 16}px` }}
                      onClick={() => onGoToChapter(index + 1)}
                    >
                      <span className={cn("min-w-0 flex-1", current && "font-bold")}>
                        {chapter.title || t("contents.untitled")}
                      </span>
                      {current ? (
                        <span className="flex h-[26px] shrink-0 items-center rounded-chip bg-reader-accent px-[11px] text-[13px] font-bold text-reader-on-accent">
                          {t("contents.reading")}
                        </span>
                      ) : null}
                      <span className="min-w-9 shrink-0 text-right text-sm text-ink-2 tabular-nums">
                        <span className="sr-only">{t("contents.pageNumber")} </span>
                        {chapter.page}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ol>
          )
        ) : bookmarks.length === 0 ? (
          <div className="flex flex-col items-center gap-2 px-3 py-12 text-center text-ink-2">
            <svg
              aria-hidden="true"
              width="30"
              height="30"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinejoin="round"
            >
              <path d="M6 4h12v17l-6-4-6 4z" />
            </svg>
            <p className="m-0 font-hand text-2xl text-ink">{t("contents.noBookmarksTitle")}</p>
            <p className="m-0 text-[15px] leading-[1.45]">{t("contents.noBookmarksHint")}</p>
          </div>
        ) : (
          <ol className="m-0 list-none p-0">
            {bookmarks.map((bookmark) => {
              const chapter = chapterOf(bookmark);
              return (
                <li key={bookmark.id}>
                  <button
                    type="button"
                    className={cn(PHONE_ROW, "min-h-16 gap-3 py-2")}
                    onClick={() => onGoToBookmark(bookmark)}
                  >
                    <svg
                      aria-hidden="true"
                      width="16"
                      height="22"
                      viewBox="0 0 18 24"
                      className="shrink-0 fill-reader-accent"
                    >
                      <path d="M1 1h16v22l-8-6-8 6z" />
                    </svg>
                    <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                      <span className="text-base font-bold tabular-nums">
                        {chapter === null
                          ? t("contents.page", { page: bookmark.page })
                          : t("search.place", {
                              chapter: chapter || t("contents.untitled"),
                              page: bookmark.page,
                            })}
                      </span>
                      {bookmark.snippet ? (
                        <span className="truncate text-sm text-ink-2">{bookmark.snippet}</span>
                      ) : null}
                    </span>
                  </button>
                </li>
              );
            })}
          </ol>
        )}
      </section>
    </BottomSheet>
  );
}

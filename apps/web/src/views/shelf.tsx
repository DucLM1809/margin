import type { Book } from "@margin/core";
import { cn, ProgressBar } from "@margin/ui";
import { useState } from "react";
import { Link } from "react-router";
import { formatPercent, t } from "../i18n/t";
import { useLibrary } from "../library-context";
import type { Layout } from "./app-shell";
import { Cover } from "./cover";

/** The grid's columns and gaps, shared with its loading skeleton. */
export const SHELF_GRID =
  "grid grid-cols-[repeat(auto-fill,minmax(min(150px,42%),1fr))] gap-x-[clamp(16px,2.4vw,24px)] gap-y-8";

/** Main's grid: three columns of smaller cards. */
export const PHONE_SHELF_GRID = "grid grid-cols-3 gap-x-3.5 gap-y-6";

/** Each layout's grid and card: its text sizes and the heart's dot. */
const CARD: Record<
  Layout,
  { grid: string; gap: string; title: string; author: string; heart: string }
> = {
  desktop: {
    grid: SHELF_GRID,
    gap: "gap-[9px]",
    title: "text-[15px]",
    author: "text-sm",
    heart: "size-[34px]",
  },
  phone: {
    grid: PHONE_SHELF_GRID,
    gap: "gap-2",
    title: "text-[13px]",
    author: "text-xs",
    heart: "size-[30px]",
  },
};

/** DesktopLibrary's grid, or Main's on a phone: one card per Book. */
export function Shelf({ books, layout }: { books: Book[]; layout: Layout }) {
  return (
    <ul aria-label={t("library.books")} className={cn("m-0 list-none p-0", CARD[layout].grid)}>
      {books.map((book) => (
        <li key={book.id}>
          <BookCard book={book} layout={layout} />
        </li>
      ))}
    </ul>
  );
}

function BookCard({ book, layout }: { book: Book; layout: Layout }) {
  const { setFavorite } = useLibrary();
  const card = CARD[layout];
  return (
    // The card's top is the cover's, so the heart sits on the cover's corner.
    <div className="relative min-w-0">
      <Link
        to={`/book/${book.id}`}
        className={cn("group flex min-w-0 flex-col rounded-sm text-ink no-underline", card.gap)}
      >
        <Cover book={book} />
        <div className="flex min-w-0 flex-col gap-0.5">
          <h3
            className={cn(
              "m-0 truncate font-ui leading-[1.25] font-bold group-hover:underline",
              card.title,
            )}
          >
            {book.title}
          </h3>
          {book.author ? (
            <p className={cn("m-0 truncate leading-snug text-ink-2", card.author)}>{book.author}</p>
          ) : null}
        </div>
        <BookStatusLine book={book} />
      </Link>
      {/* Beside the link, not in it: a button inside a link can't be reached on its own. */}
      <FavoriteButton
        book={book}
        onToggle={(favorite) => setFavorite({ bookId: book.id, favorite })}
        className="absolute -top-2 -right-2"
        dotClassName={card.heart}
      />
    </div>
  );
}

/**
 * The heart on a cover's corner, placed by `className`; it pops when a Book
 * becomes a favorite. `onToggle` asks for the Book to become one, or stop being one.
 */
export function FavoriteButton({
  book,
  onToggle,
  className,
  dotClassName = CARD.desktop.heart,
}: {
  book: Book;
  onToggle: (favorite: boolean) => void;
  className: string;
  /** The card-coloured dot's size: 34 px, or 30 px on Main's smaller cards. */
  dotClassName?: string;
}) {
  // Counts the hearts filled by a tap; a new count remounts the icon to play the pop again.
  const [pops, setPops] = useState(0);
  return (
    <button
      type="button"
      aria-label={t(book.favorite ? "book.favorite.remove" : "book.favorite.add", {
        title: book.title,
      })}
      onClick={() => {
        if (!book.favorite) setPops((count) => count + 1);
        onToggle(!book.favorite);
      }}
      // A 44 px target around a 34 px card-coloured dot on the cover's corner.
      className={cn(
        "group/heart flex size-11 items-center justify-center rounded-full",
        book.favorite ? "text-orange-ink" : "text-ink-2",
        className,
      )}
    >
      <span
        className={cn(
          "flex items-center justify-center rounded-full bg-card shadow-cover transition-transform duration-(--motion-press) group-hover/heart:scale-[1.08] motion-reduce:transition-none motion-reduce:group-hover/heart:scale-100",
          dotClassName,
        )}
      >
        <Heart key={pops} filled={book.favorite} popped={pops > 0} />
      </span>
    </button>
  );
}

/** The heart drawn on a favorite toggle: filled for a favorite, popping when a tap fills it. */
function Heart({
  filled,
  popped,
  className,
}: {
  filled: boolean;
  popped: boolean;
  className?: string;
}) {
  return (
    <svg
      aria-hidden="true"
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill={filled ? "currentColor" : "none"}
      stroke="currentColor"
      strokeWidth="2.2"
      strokeLinejoin="round"
      className={cn(
        filled && popped && "motion-safe:animate-[favorite-pop_var(--motion-favorite)_ease-out]",
        className,
      )}
    >
      <path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z" />
    </svg>
  );
}

/** The heart on Book detail and Finished below DESKTOP_MIN_WIDTH: a pill on the forest band, saying whether the Book is a favorite. */
export function FavoritePill({
  book,
  onToggle,
}: {
  book: Book;
  onToggle: (favorite: boolean) => void;
}) {
  // Counts the hearts filled by a tap; a new count remounts the icon to play the pop again.
  const [pops, setPops] = useState(0);
  return (
    // Its label says the state, so it isn't also a pressed toggle (that would announce it twice).
    <button
      type="button"
      onClick={() => {
        if (!book.favorite) setPops((count) => count + 1);
        onToggle(!book.favorite);
      }}
      className="flex h-10 items-center gap-2 self-start rounded-full border-[1.5px] border-on-forest-2 pr-4 pl-3 text-sm font-semibold text-on-forest transition-[background-color,transform] duration-(--motion-press) hover:bg-hover-forest active:scale-[0.97] motion-reduce:transition-none motion-reduce:active:scale-100"
    >
      <Heart key={pops} filled={book.favorite} popped={pops > 0} className="text-on-ink-2" />
      {t(book.favorite ? "book.favorite.pill.inFavorites" : "book.favorite.pill.add")}
    </button>
  );
}

/** Reading as a bar with the share read; New and Finished as a word. */
function BookStatusLine({ book }: { book: Book }) {
  switch (book.status) {
    case "NEW":
      return (
        <span className="text-[13px] leading-normal font-bold text-orange-ink">
          {t("book.status.new")}
        </span>
      );
    case "READING":
      return <BookProgress book={book} tone="paper" />;
    case "FINISHED":
      return (
        <span className="text-[13px] leading-normal font-bold text-ink-2">
          {t("book.status.finished")}
        </span>
      );
    default: {
      const _exhaustive: never = book.status;
      return _exhaustive;
    }
  }
}

/** How the share read looks on each ground: the grid's paper or the forest band. */
const PROGRESS_TONE = {
  paper: { row: "gap-1.5", bar: "h-[3px]", share: "text-ink-2" },
  forest: { row: "gap-2", bar: "bg-forest-track", share: "text-on-forest-2" },
} as const;

/** A Book's progress bar with the share read beside it. */
export function BookProgress({
  book,
  tone,
  className,
}: {
  book: Book;
  tone: keyof typeof PROGRESS_TONE;
  className?: string;
}) {
  const fraction = book.progress?.fraction ?? 0;
  const look = PROGRESS_TONE[tone];
  return (
    <span className={cn("flex items-center", look.row, className)}>
      <ProgressBar
        value={fraction}
        label={t("book.progress", { title: book.title })}
        className={cn("flex-1", look.bar)}
      />
      <span className={cn("text-[13px] leading-4 tabular-nums", look.share)}>
        {formatPercent(fraction)}
      </span>
    </span>
  );
}

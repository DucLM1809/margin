import type { Book } from "@margin/core";
import { cn, ProgressBar } from "@margin/ui";
import { useState } from "react";
import { Link } from "react-router";
import { t } from "../i18n/t";
import { useLibrary } from "../library-context";
import { Cover } from "./cover";

const percent = new Intl.NumberFormat(undefined, { style: "percent", maximumFractionDigits: 0 });

/** The grid's columns and gaps, shared with its loading skeleton. */
export const SHELF_GRID =
  "grid grid-cols-[repeat(auto-fill,minmax(min(148px,42%),1fr))] gap-x-[clamp(16px,2.4vw,32px)] gap-y-9";

/** DesktopLibrary's grid: one card per Book. */
export function Shelf({ books }: { books: Book[] }) {
  return (
    <ul aria-label={t("library.books")} className={cn("m-0 list-none p-0", SHELF_GRID)}>
      {books.map((book) => (
        <li key={book.id}>
          <BookCard book={book} />
        </li>
      ))}
    </ul>
  );
}

function BookCard({ book }: { book: Book }) {
  return (
    <div className="relative">
      <Link
        to={`/read/${book.id}`}
        className="group flex flex-col gap-3 rounded-sm text-ink no-underline"
      >
        <Cover book={book} />
        <div className="flex flex-col gap-1">
          <h2 className="m-0 line-clamp-2 font-display group-hover:underline text-[17px] leading-tight font-semibold tracking-[-0.01em]">
            {book.title}
          </h2>
          {book.author ? (
            <p className="m-0 line-clamp-1 text-sm leading-snug text-ink-2">{book.author}</p>
          ) : null}
          <BookStatusLine book={book} />
        </div>
      </Link>
      {/* Beside the link, not in it: a button inside a link can't be reached on its own. */}
      <FavoriteButton book={book} />
    </div>
  );
}

/** The heart on a cover's corner; it pops when a Book becomes a favorite. */
function FavoriteButton({ book }: { book: Book }) {
  const { setFavorite } = useLibrary();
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
        setFavorite({ bookId: book.id, favorite: !book.favorite });
      }}
      className="absolute top-1.5 right-1.5 flex size-9 items-center justify-center rounded-full bg-card/90 text-ink shadow-[0_1px_3px_rgb(26_23_20/0.22)] hover:bg-card"
    >
      <svg
        key={pops}
        aria-hidden="true"
        width="18"
        height="18"
        viewBox="0 0 24 24"
        fill={book.favorite ? "currentColor" : "none"}
        stroke="currentColor"
        strokeWidth="2.2"
        strokeLinejoin="round"
        className={cn(
          book.favorite && "text-orange",
          book.favorite &&
            pops > 0 &&
            "motion-safe:animate-[favorite-pop_var(--motion-favorite)_ease-out]",
        )}
      >
        <path d="M12 20s-7.5-4.6-7.5-10.1A4.4 4.4 0 0 1 12 7.3a4.4 4.4 0 0 1 7.5 2.6C19.5 15.4 12 20 12 20Z" />
      </svg>
    </button>
  );
}

/** New as a chip, Reading as a share read with a bar, Finished as a word. */
function BookStatusLine({ book }: { book: Book }) {
  switch (book.status) {
    case "NEW":
      return (
        <span className="mt-1 self-start rounded-chip bg-orange-tint px-2.5 py-0.5 text-xs font-bold text-orange-ink">
          {t("book.status.new")}
        </span>
      );
    case "READING": {
      const fraction = book.progress?.fraction ?? 0;
      return (
        <span className="mt-1.5 flex items-center gap-2.5">
          <ProgressBar
            value={fraction}
            label={t("book.progress", { title: book.title })}
            className="flex-1"
          />
          <span className="text-xs font-bold text-ink-2 tabular-nums">
            {percent.format(fraction)}
          </span>
        </span>
      );
    }
    case "FINISHED":
      return (
        <span className="mt-1 self-start text-xs font-bold text-forest">
          {t("book.status.finished")}
        </span>
      );
    default: {
      const _exhaustive: never = book.status;
      return _exhaustive;
    }
  }
}

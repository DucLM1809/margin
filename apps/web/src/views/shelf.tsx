import type { Book } from "@margin/core";
import { ProgressBar } from "@margin/ui";
import { Link } from "react-router";
import { t } from "../i18n/t";
import { Cover } from "./cover";

const percent = new Intl.NumberFormat(undefined, { style: "percent", maximumFractionDigits: 0 });

/** DesktopLibrary's grid: one card per Book. */
export function Shelf({ books }: { books: Book[] }) {
  return (
    <ul
      aria-label={t("library.books")}
      className="m-0 grid list-none grid-cols-[repeat(auto-fill,minmax(min(148px,42%),1fr))] gap-x-[clamp(16px,2.4vw,32px)] gap-y-9 p-0"
    >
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

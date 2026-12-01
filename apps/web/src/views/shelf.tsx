import type { Book } from "@margin/core";
import { BookCover } from "@margin/ui";
import { Link } from "react-router";
import { t } from "../i18n/t";
import { useCoverUrl } from "./use-cover-url";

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
  const coverUrl = useCoverUrl(book);
  return (
    <Link
      to={`/read/${book.id}`}
      className="group flex flex-col gap-3 rounded-sm text-ink no-underline"
    >
      {book.cover.kind === "image" ? (
        <BookCover kind="image" src={coverUrl} title={book.title} />
      ) : (
        <BookCover
          kind="generated"
          background={book.cover.background}
          foreground={book.cover.foreground}
          title={book.title}
        />
      )}
      <div className="flex flex-col gap-1">
        <h2 className="m-0 line-clamp-2 font-display group-hover:underline text-[17px] leading-tight font-semibold tracking-[-0.01em]">
          {book.title}
        </h2>
        {book.author ? (
          <p className="m-0 line-clamp-1 text-sm leading-snug text-ink-2">{book.author}</p>
        ) : null}
        {/* Reading progress and Finished arrive with the reader. */}
        {book.status === "NEW" ? (
          <span className="mt-1 self-start rounded-chip bg-orange-tint px-2.5 py-0.5 text-xs font-bold text-orange-ink">
            {t("book.status.new")}
          </span>
        ) : null}
      </div>
    </Link>
  );
}

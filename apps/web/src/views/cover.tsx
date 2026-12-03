import type { Book } from "@margin/core";
import { BookCover } from "@margin/ui";
import { useCoverUrl } from "./use-cover-url";

/** A Book's cover: its own image once loaded, or its Generated cover. */
export function Cover({ book }: { book: Book }) {
  const coverUrl = useCoverUrl(book);
  return book.cover.kind === "image" ? (
    <BookCover kind="image" src={coverUrl} title={book.title} />
  ) : (
    <BookCover
      kind="generated"
      background={book.cover.background}
      foreground={book.cover.foreground}
      author={book.author}
      title={book.title}
    />
  );
}

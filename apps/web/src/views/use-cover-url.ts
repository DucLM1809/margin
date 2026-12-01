import type { Book } from "@margin/core";
import { useEffect, useState } from "react";
import { useLibrary } from "../library-context";

/** An object URL for a Book's cover image, revoked when no longer shown. */
export function useCoverUrl(book: Book): string | null {
  const { library } = useLibrary();
  const [url, setUrl] = useState<string | null>(null);
  const hasImage = book.cover.kind === "image";

  useEffect(() => {
    if (!hasImage) return;
    let cancelled = false;
    let created: string | null = null;
    void library
      .cover(book.id)
      .then((blob) => {
        if (cancelled || !blob) return;
        created = URL.createObjectURL(blob);
        setUrl(created);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
      if (created) URL.revokeObjectURL(created);
      setUrl(null);
    };
  }, [library, book.id, hasImage]);

  return url;
}

import { cn } from "./cn";

/** Cover colours from the design tokens (--cv-*). */
export type CoverColour = "orange" | "ink" | "forest" | "sage" | "blush" | "butter" | "cream";

const BACKGROUND: Record<CoverColour, string> = {
  orange: "bg-cv-orange",
  ink: "bg-cv-ink",
  forest: "bg-cv-forest",
  sage: "bg-cv-sage",
  blush: "bg-cv-blush",
  butter: "bg-cv-butter",
  cream: "bg-cv-cream",
};

const FOREGROUND: Record<CoverColour, string> = {
  orange: "text-cv-orange",
  ink: "text-cv-ink",
  forest: "text-cv-forest",
  sage: "text-cv-sage",
  blush: "text-cv-blush",
  butter: "text-cv-butter",
  cream: "text-cv-cream",
};

export type BookCoverProps = { title: string } & (
  | {
      kind: "image";
      /** Object or asset URL of the cover image; null while it loads. */
      src: string | null;
    }
  | {
      kind: "generated";
      background: CoverColour;
      foreground: CoverColour;
      /** Printed under the title; null when the EPUB names no author. */
      author: string | null;
    }
);

/**
 * A Book's cover at 2:3: its own image, or a Generated cover (colour,
 * hand-lettered title and the author when known). Decorative: the Book's title
 * is always shown beside it.
 */
export function BookCover(props: BookCoverProps) {
  // The spine shade and drop shadow come from the cover-shadow token.
  const frame =
    "@container relative aspect-[2/3] w-full overflow-hidden rounded-cover shadow-cover";

  if (props.kind === "image") {
    return (
      <div data-testid="book-cover" className={cn(frame, "bg-paper-2")}>
        {props.src ? (
          <>
            <img src={props.src} alt="" className="size-full object-cover" draggable={false} />
            {/* The image hides the frame's inset spine shade, so draw it again on top. */}
            <span className="pointer-events-none absolute inset-0 rounded-[inherit] shadow-cover" />
          </>
        ) : null}
      </div>
    );
  }

  return (
    <div
      aria-hidden="true"
      data-testid="book-cover"
      className={cn(frame, BACKGROUND[props.background], FOREGROUND[props.foreground])}
    >
      {/* Sized in cqw, so it sits inside the frame (the query container), not on it. */}
      <div className="absolute inset-0 flex flex-col justify-between gap-[4cqw] pt-[9cqw] pr-[8cqw] pb-[7cqw] pl-[10cqw]">
        <span className="line-clamp-5 font-hand text-[14cqw] leading-[1.02] [overflow-wrap:break-word] hyphens-auto">
          {props.title}
        </span>
        {props.author ? (
          <span className="line-clamp-2 font-ui text-[6.7cqw] leading-[1.3] font-semibold [overflow-wrap:break-word]">
            {props.author}
          </span>
        ) : null}
      </div>
    </div>
  );
}

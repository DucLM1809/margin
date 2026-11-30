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

export type BookCoverProps = { title: string; className?: string } & (
  | {
      kind: "image";
      /** Object or asset URL of the cover image; null while it loads. */
      src: string | null;
    }
  | { kind: "generated"; background: CoverColour; foreground: CoverColour }
);

/**
 * A Book's cover at 2:3: its own image, or a Generated cover (colour plus
 * hand-lettered title). Decorative: the Book's title is always shown beside it.
 */
export function BookCover(props: BookCoverProps) {
  const frame = cn(
    "@container relative aspect-[2/3] w-full overflow-hidden rounded-sm shadow-[0_1px_2px_rgb(26_23_20/0.12),0_6px_16px_-6px_rgb(26_23_20/0.28)]",
    props.className,
  );

  if (props.kind === "image") {
    return (
      <div className={cn(frame, "bg-paper-2")}>
        {props.src ? (
          <img src={props.src} alt="" className="size-full object-cover" draggable={false} />
        ) : null}
      </div>
    );
  }

  return (
    <div
      aria-hidden="true"
      className={cn(frame, BACKGROUND[props.background], FOREGROUND[props.foreground])}
    >
      {/* Sized in cqw, so it sits inside the frame (the query container), not on it. */}
      <div className="absolute inset-0 flex flex-col justify-between py-[11cqw] pr-[9cqw] pl-[13cqw]">
        {/* The spine fold a hardback has near its left edge. */}
        <span className="absolute inset-y-0 left-[5cqw] w-px bg-current opacity-25" />
        <span className="line-clamp-5 font-hand text-[13.5cqw] leading-[1.08] [overflow-wrap:break-word] hyphens-auto">
          {props.title}
        </span>
        <svg viewBox="0 0 60 8" className="w-[38cqw] opacity-80" fill="none">
          <path
            d="M2 5 C 18 1.5, 38 1.5, 58 4"
            stroke="currentColor"
            strokeWidth="2.2"
            strokeLinecap="round"
          />
        </svg>
      </div>
    </div>
  );
}

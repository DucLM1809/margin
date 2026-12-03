import { cn } from "./cn";

/** The ground a Skeleton sits on: the paper page, or the forest band. */
export type SkeletonTone = "paper" | "forest";

const TONE: Record<SkeletonTone, string> = {
  paper:
    "bg-line-soft bg-[linear-gradient(90deg,var(--line-soft)_30%,var(--paper-2)_50%,var(--line-soft)_70%)]",
  forest:
    "bg-forest-track bg-[linear-gradient(90deg,var(--forest-track)_30%,var(--forest-2)_50%,var(--forest-track)_70%)]",
};

export interface SkeletonProps {
  /** Which ground it sits on; paper unless it is inside the forest band. */
  tone?: SkeletonTone;
  className?: string;
}

/**
 * A block standing in for content that is still loading: a soft shape with a
 * light sweeping across it every 1.5 s, still under reduced motion. Hidden
 * from screen readers; say what is loading next to it.
 */
export function Skeleton({ tone = "paper", className }: SkeletonProps) {
  return (
    <div
      aria-hidden="true"
      data-skeleton=""
      className={cn(
        "rounded-md bg-size-[200%_100%] motion-safe:animate-shimmer",
        TONE[tone],
        className,
      )}
    />
  );
}

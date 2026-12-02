import { cn } from "./cn";

export interface SkeletonProps {
  className?: string;
}

/**
 * A block standing in for content that is still loading: a soft shape with a
 * light sweeping across it every 1.5 s, still under reduced motion. Hidden
 * from screen readers; say what is loading next to it.
 */
export function Skeleton({ className }: SkeletonProps) {
  return (
    <div
      aria-hidden="true"
      data-skeleton=""
      className={cn(
        "rounded-md bg-line-soft bg-[linear-gradient(90deg,var(--line-soft)_30%,var(--paper-2)_50%,var(--line-soft)_70%)] bg-size-[200%_100%] motion-safe:animate-shimmer",
        className,
      )}
    />
  );
}

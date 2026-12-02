import type { ComponentProps } from "react";
import { cn } from "./cn";

export type ChipProps = Omit<ComponentProps<"button">, "aria-pressed"> & {
  /** Whether this chip is the chosen one in its group; announced as pressed. */
  selected: boolean;
};

/** A pill-shaped choice, one of a row; ink when selected, outlined when not. */
export function Chip({ selected, className, type = "button", ...props }: ChipProps) {
  return (
    <button
      type={type}
      aria-pressed={selected}
      className={cn(
        "inline-flex h-9 items-center gap-1.5 rounded-chip border-[1.5px] px-3.5 font-ui text-sm font-bold whitespace-nowrap transition-colors duration-(--motion-press) motion-reduce:transition-none",
        selected ? "border-ink bg-ink text-on-ink" : "border-line text-ink hover:bg-hover",
        className,
      )}
      {...props}
    />
  );
}

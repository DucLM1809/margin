import type { ComponentProps } from "react";
import { cn } from "./cn";

export type SearchFieldProps = Omit<ComponentProps<"input">, "type"> & {
  /** What is searched, for screen readers; the placeholder is not a label. */
  "aria-label": string;
};

/** A search box with a magnifier, announced as a searchbox. */
export function SearchField({ className, ...props }: SearchFieldProps) {
  return (
    <div className={cn("relative", className)}>
      <svg
        aria-hidden="true"
        width="18"
        height="18"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.2"
        strokeLinecap="round"
        className="pointer-events-none absolute top-1/2 left-3.5 -translate-y-1/2 text-ink-2"
      >
        <circle cx="11" cy="11" r="6.5" />
        <path d="m16 16 4.5 4.5" />
      </svg>
      <input
        type="search"
        autoComplete="off"
        spellCheck={false}
        className="h-11 w-full rounded-md border-[1.5px] border-line bg-card pr-3 pl-10 font-ui text-base text-ink placeholder:text-ink-2 hover:border-line-drop focus-visible:border-ink"
        {...props}
      />
    </div>
  );
}

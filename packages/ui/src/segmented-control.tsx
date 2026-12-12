import { useId, type ReactNode } from "react";
import { cn } from "./cn";

export interface SegmentedOption<T extends string | number> {
  value: T;
  label: ReactNode;
}

export interface SegmentedControlProps<T extends string | number> {
  /** The group's visible name, announced with the chosen segment. */
  legend: string;
  options: readonly SegmentedOption<T>[];
  value: T;
  onChange: (value: T) => void;
  /** Shows the choice but blocks changing it. */
  disabled?: boolean;
  /** A note under the segments, announced with the group (why it is disabled, say). */
  description?: string | null;
  /** How the chosen segment shows: raised on the card colour, or filled with ink (phone Settings). */
  chosen?: "raised" | "ink";
}

/**
 * A labelled radio group drawn as equal segments on the soft background, the
 * chosen one raised. Arrow keys move the choice, as in any radio group.
 */
export function SegmentedControl<T extends string | number>({
  legend,
  options,
  value,
  onChange,
  disabled = false,
  description = null,
  chosen = "raised",
}: SegmentedControlProps<T>) {
  const group = useId();
  const descriptionId = `${group}-description`;
  return (
    <fieldset
      disabled={disabled}
      aria-describedby={description ? descriptionId : undefined}
      className="m-0 flex min-w-0 flex-col gap-2 border-0 p-0"
    >
      <legend className="mb-2 p-0 text-sm font-bold text-ink-2">{legend}</legend>
      <div className="grid auto-cols-fr grid-flow-col gap-1 rounded-lg bg-paper-2 p-1">
        {options.map((option) => (
          <label
            key={String(option.value)}
            className={cn(
              "relative flex min-h-11 min-w-0 cursor-pointer items-center justify-center rounded-md px-2 text-center font-ui text-[15px] font-medium text-ink transition-colors duration-(--motion-press) motion-reduce:transition-none",
              chosen === "raised"
                ? "hover:bg-hover has-checked:bg-card has-checked:font-bold has-checked:shadow-raised has-checked:hover:bg-card"
                : "font-semibold hover:bg-hover has-checked:bg-ink has-checked:text-on-ink has-checked:hover:bg-ink",
              "has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-ink",
              "has-disabled:cursor-not-allowed has-disabled:hover:bg-transparent",
              chosen === "raised"
                ? "has-disabled:has-checked:hover:bg-card"
                : "has-disabled:has-checked:hover:bg-ink",
            )}
          >
            <input
              type="radio"
              name={group}
              // Scroll margin: scrolled into view in a sheet, the label's focus ring shows whole.
              className="absolute inset-0 m-0 scroll-m-2 cursor-pointer appearance-none rounded-md opacity-0 disabled:cursor-not-allowed"
              checked={option.value === value}
              onChange={() => onChange(option.value)}
            />
            {option.label}
          </label>
        ))}
      </div>
      {description ? (
        <p id={descriptionId} className="m-0 text-sm text-ink-2">
          {description}
        </p>
      ) : null}
    </fieldset>
  );
}

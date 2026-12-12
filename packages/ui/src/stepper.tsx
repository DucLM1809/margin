import { useId, type ComponentProps } from "react";
import { cn } from "./cn";

export interface StepperProps<T extends string | number> {
  /** The Stepper's visible name, announced with its value. */
  label: string;
  /** Every value it can show, in order, smallest first. */
  values: readonly T[];
  value: T;
  onChange: (value: T) => void;
  /** How a value reads, on screen and to a screen reader ("18 px"). */
  format: (value: T) => string;
  /** Names of the step-down and step-up buttons ("Smaller text"). */
  smallerLabel: string;
  largerLabel: string;
  /** The label above a bar of the buttons and value, or on one row before them (phone Settings). */
  layout?: "stacked" | "row";
}

/**
 * Smaller / value / larger over an ordered list of values: a small "A", the
 * value, and a large "A". At either end its button is disabled. The buttons
 * stay focusable when disabled (aria-disabled), so stepping to an end with the
 * keyboard doesn't drop focus. Each change is announced.
 */
export function Stepper<T extends string | number>({
  label,
  values,
  value,
  onChange,
  format,
  smallerLabel,
  largerLabel,
  layout = "stacked",
}: StepperProps<T>) {
  const id = useId();
  const labelId = `${id}-label`;
  const valueId = `${id}-value`;
  const at = values.indexOf(value);
  const smaller = at > 0 ? values[at - 1] : undefined;
  const larger = at >= 0 ? values[at + 1] : undefined;
  const row = layout === "row";
  return (
    <div
      role="group"
      aria-labelledby={labelId}
      className={cn("flex min-w-0", row ? "items-center gap-2.5" : "flex-col gap-2")}
    >
      <span
        id={labelId}
        className={row ? "flex-1 text-base font-semibold text-ink" : "text-sm font-bold text-ink-2"}
      >
        {label}
      </span>
      <div
        className={
          row
            ? "flex items-center gap-2.5"
            : "grid grid-cols-[1fr_auto_1fr] items-center gap-1 rounded-lg bg-paper-2 p-1"
        }
      >
        <StepButton
          aria-label={smallerLabel}
          aria-describedby={valueId}
          to={smaller}
          onStep={onChange}
          className={cn("text-[15px]", row && ROW_BUTTON)}
        />
        <output
          aria-live="polite"
          className={cn(
            "text-center font-ui text-[15px] text-ink tabular-nums",
            row ? "w-[54px]" : "min-w-[72px] px-2 font-bold",
          )}
        >
          {/* Describes the buttons: a span, since not every accessible-name engine reads an output's text. */}
          <span id={valueId}>{format(value)}</span>
        </output>
        <StepButton
          aria-label={largerLabel}
          aria-describedby={valueId}
          to={larger}
          onStep={onChange}
          className={cn(row ? "text-[22px]" : "text-[24px]", row && ROW_BUTTON)}
        />
      </div>
    </div>
  );
}

/** A row Stepper's buttons: outlined 48 x 44 tap targets on the page, as on the phone Settings artboard. */
const ROW_BUTTON =
  "h-11 w-12 border-[1.5px] border-line bg-transparent font-extrabold shadow-none hover:bg-hover";

function StepButton<T extends string | number>({
  to,
  onStep,
  className,
  ...props
}: Omit<ComponentProps<"button">, "onClick" | "aria-disabled" | "children"> & {
  /** The value this button steps to; none at the end of the list. */
  to: T | undefined;
  onStep: (value: T) => void;
}) {
  const atEnd = to === undefined;
  return (
    <button
      type="button"
      aria-disabled={atEnd}
      onClick={() => {
        if (to !== undefined) onStep(to);
      }}
      className={cn(
        "flex h-10 items-center justify-center rounded-md bg-card font-display leading-none font-semibold text-ink shadow-raised transition-transform duration-(--motion-press) active:scale-[0.97] motion-reduce:transition-none motion-reduce:active:scale-100",
        "aria-disabled:cursor-not-allowed aria-disabled:bg-transparent aria-disabled:opacity-40 aria-disabled:shadow-none aria-disabled:active:scale-100",
        className,
      )}
      {...props}
    >
      <span aria-hidden="true">A</span>
    </button>
  );
}

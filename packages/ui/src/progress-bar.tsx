import { cn } from "./cn";

export interface ProgressBarProps {
  /** How far along, from 0 to 1. */
  value: number;
  /** What the bar measures, for screen readers. */
  label: string;
  className?: string;
}

/** A thin orange bar on a line-coloured track. */
export function ProgressBar({ value, label, className }: ProgressBarProps) {
  const percent = Math.round(Math.min(1, Math.max(0, value)) * 100);
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={percent}
      className={cn("h-1 w-full overflow-hidden rounded-full bg-line", className)}
    >
      <div className="h-full rounded-full bg-orange" style={{ width: `${percent}%` }} />
    </div>
  );
}

export interface IndeterminateBarProps {
  /** Id of the element naming what is under way. */
  labelledBy: string;
  className?: string;
}

/** A bar whose fill sweeps across while work of unknown length runs; still under reduced motion. */
export function IndeterminateBar({ labelledBy, className }: IndeterminateBarProps) {
  return (
    <div
      role="progressbar"
      aria-labelledby={labelledBy}
      className={cn("relative h-1 w-full overflow-hidden rounded-full bg-line", className)}
    >
      <div className="absolute inset-y-0 left-0 w-2/5 rounded-full bg-orange motion-safe:animate-indeterminate" />
    </div>
  );
}

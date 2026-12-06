import { useId } from "react";
import { cn } from "./cn";

export interface SwitchProps {
  /** The switch's visible name, announced with its state. */
  label: string;
  /** A quieter line under the name, announced as the switch's description. */
  description?: string | null;
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
  className?: string;
}

/**
 * An on/off switch with its name beside it: a real switch (role "switch"
 * with its state), toggled by click, Space or Enter. The track fills with
 * ink when on.
 */
export function Switch({
  label,
  description = null,
  checked,
  onChange,
  disabled = false,
  className,
}: SwitchProps) {
  const id = useId();
  const labelId = `${id}-label`;
  const descriptionId = `${id}-description`;
  return (
    <div className={cn("flex items-center justify-between gap-4", className)}>
      <div className="flex min-w-0 flex-col gap-0.5">
        <span id={labelId} className="text-[17px] font-bold text-ink">
          {label}
        </span>
        {description ? (
          <span id={descriptionId} className="text-[15px] text-ink-2">
            {description}
          </span>
        ) : null}
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-labelledby={labelId}
        aria-describedby={description ? descriptionId : undefined}
        disabled={disabled}
        onClick={() => onChange(!checked)}
        className={cn(
          // 44 px tall to touch, the track drawn inside it.
          "group relative flex h-11 w-[60px] shrink-0 cursor-pointer items-center rounded-full",
          "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink",
          "disabled:cursor-not-allowed disabled:opacity-40",
        )}
      >
        <span
          aria-hidden="true"
          className={cn(
            "absolute inset-x-0 h-8 rounded-full border-[1.5px] transition-colors duration-(--motion-press) motion-reduce:transition-none",
            checked ? "border-ink bg-ink" : "border-ink-2 bg-paper-2",
          )}
        />
        <span
          aria-hidden="true"
          className={cn(
            "absolute top-1/2 size-6 -translate-y-1/2 rounded-full shadow-raised transition-[left] duration-(--motion-press) motion-reduce:transition-none",
            checked ? "left-[32px] bg-paper" : "left-1 bg-ink-2",
          )}
        />
      </button>
    </div>
  );
}

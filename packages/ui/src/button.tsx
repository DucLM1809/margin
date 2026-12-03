import { cva, type VariantProps } from "class-variance-authority";
import type { ComponentProps } from "react";
import { cn } from "./cn";

const buttonStyles = cva(
  "inline-flex items-center justify-center gap-2 rounded-md whitespace-nowrap transition-[background-color,transform] duration-(--motion-press) active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-40 disabled:active:scale-100 motion-reduce:transition-none motion-reduce:active:scale-100",
  {
    // Sizes come before variants, so the text variant's tighter padding wins the merge.
    variants: {
      size: {
        default: "h-12 px-[22px] font-ui text-base font-bold",
        /** The hand-lettered main action: the one thing to do next on a screen. */
        hand: "h-14 px-[30px] font-hand text-[25px] font-normal",
      },
      variant: {
        ink: "bg-ink text-on-ink hover:bg-ink-hover",
        /** Cream on the forest band (on paper it reads as a quiet button). */
        cream: "bg-paper text-ink hover:bg-card",
        outline: "border-[1.5px] border-ink text-ink hover:bg-hover",
        danger: "border-[1.5px] border-danger text-danger hover:bg-danger-tint",
        /** A danger action beside a main one, with no border. */
        "danger-text": "text-danger hover:bg-danger-tint",
        text: "px-3 text-orange-ink hover:text-ink hover:underline",
      },
    },
    defaultVariants: { size: "default", variant: "ink" },
  },
);

/**
 * Margin's button styles (SRS section 6, plus the design's danger text button) in two sizes, on the shadcn/ui
 * Button pattern. Also styles a Link that should look like a button.
 */
export function buttonVariants(props?: Parameters<typeof buttonStyles>[0]): string {
  return cn(buttonStyles(props));
}

export type ButtonProps = ComponentProps<"button"> & VariantProps<typeof buttonStyles>;

export function Button({ className, variant, size, type = "button", ...props }: ButtonProps) {
  return <button type={type} className={buttonVariants({ variant, size, className })} {...props} />;
}

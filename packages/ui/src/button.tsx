import { cva, type VariantProps } from "class-variance-authority";
import type { ComponentProps } from "react";
import { cn } from "./cn";

/** Margin's five button styles (SRS section 6), on the shadcn/ui Button pattern. */
export const buttonVariants = cva(
  "inline-flex h-12 items-center justify-center gap-2 rounded-md px-[22px] font-ui text-base font-bold whitespace-nowrap transition-[background-color,transform] duration-(--motion-press) active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-40 disabled:active:scale-100 motion-reduce:transition-none motion-reduce:active:scale-100",
  {
    variants: {
      variant: {
        ink: "bg-ink text-on-ink hover:bg-ink-hover",
        cream: "bg-paper text-ink hover:bg-card",
        outline: "border-[1.5px] border-ink text-ink hover:bg-hover",
        danger: "border-[1.5px] border-danger text-danger hover:bg-danger-tint",
        text: "px-3 text-orange-ink hover:text-ink hover:underline",
      },
    },
    defaultVariants: { variant: "ink" },
  },
);

export type ButtonProps = ComponentProps<"button"> & VariantProps<typeof buttonVariants>;

export function Button({ className, variant, type = "button", ...props }: ButtonProps) {
  return <button type={type} className={cn(buttonVariants({ variant }), className)} {...props} />;
}

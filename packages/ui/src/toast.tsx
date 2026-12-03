import type { ReactNode } from "react";

export interface ToastProps {
  /** What happened; nothing shows while it is null or false. */
  children: ReactNode;
  className?: string;
}

/**
 * A forest note confirming what just happened. The status region stays in the
 * page while it is empty, so screen readers announce the message when it
 * appears. It rises in, except under reduced motion.
 */
export function Toast({ children, className }: ToastProps) {
  return (
    <div role="status" className={className}>
      {children == null || children === false ? null : (
        <div className="flex w-fit max-w-full animate-rise-in flex-col gap-1 rounded-xl bg-forest px-[18px] py-3.5 text-[15px] leading-snug text-on-forest motion-reduce:animate-none">
          {children}
        </div>
      )}
    </div>
  );
}

/** A Toast's quieter second line. */
export function ToastDetail({ children }: { children: ReactNode }) {
  return <span className="text-sm text-on-forest-2">{children}</span>;
}

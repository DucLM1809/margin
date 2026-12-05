import { useEffect, useState } from "react";

/** Where a screen's Toast floats: centred above the bottom edge, over everything. */
export const FLOATING_TOAST =
  "pointer-events-none fixed inset-x-0 bottom-6 z-30 flex justify-center px-4";

/** How long a Toast stays up (ms). */
const TOAST_DURATION = 3000;

/**
 * A Toast's message, cleared a few seconds after it is set; setting a new one
 * starts the time again.
 */
export function useToast(): [string | null, (message: string | null) => void] {
  const [toast, setToast] = useState<string | null>(null);
  useEffect(() => {
    if (toast === null) return;
    const timer = window.setTimeout(() => setToast(null), TOAST_DURATION);
    return () => window.clearTimeout(timer);
  }, [toast]);
  return [toast, setToast];
}

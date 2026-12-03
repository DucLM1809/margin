import { useLayoutEffect, useState, type RefObject } from "react";

/** An element's width (CSS px, its border box), kept up to date; null until it is laid out. */
export function useElementWidth(element: RefObject<HTMLElement | null>): number | null {
  const [width, setWidth] = useState<number | null>(null);
  useLayoutEffect(() => {
    const observed = element.current;
    if (!observed) return;
    const measure = () => setWidth(observed.getBoundingClientRect().width);
    measure();
    const resize = new ResizeObserver(measure);
    resize.observe(observed);
    return () => resize.disconnect();
  }, [element]);
  return width;
}

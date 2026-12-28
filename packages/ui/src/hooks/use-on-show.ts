import { useEffect, useRef, type RefObject } from "react";

/** Calls `onShow` when the element is in view, so a picture loads only then. */
export function useOnShow(element: RefObject<HTMLElement | null>, onShow: (() => void) | undefined): void {
  const show = useRef(onShow);
  show.current = onShow;
  const waits = onShow !== undefined;
  useEffect(() => {
    if (!waits || !element.current) return;
    if (typeof IntersectionObserver === "undefined") {
      show.current?.();
      return;
    }
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) show.current?.();
    });
    observer.observe(element.current);
    return () => observer.disconnect();
  }, [element, waits]);
}

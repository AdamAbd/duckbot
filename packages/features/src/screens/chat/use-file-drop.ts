import { PLATFORM } from "@duckbot/ui";
import { useEffect, useRef, useState, type RefObject } from "react";

/**
 * Web and Desktop: the User drops files on the full panel around `ref`, a chat or a Thread Panel. True while
 * files are over it. `locked`: the Composer takes no files now, and `onDrop` tells the User why.
 */
export function useFileDrop(
  ref: RefObject<HTMLElement | null>,
  { locked, onDrop }: { locked: boolean; onDrop: (files: File[]) => void },
): boolean {
  const [dragging, setDragging] = useState(false);
  const counter = useRef(0);
  const live = useRef(onDrop);
  live.current = onDrop;
  useEffect(() => {
    if ((PLATFORM as string) !== "web") return;
    const el = ref.current;
    if (!el) return;
    const target = el.closest<HTMLElement>('main, [data-slot="right-panel"]') ?? el;
    const hasFiles = (e: DragEvent) =>
      Boolean(e.dataTransfer?.types && Array.from(e.dataTransfer.types).includes("Files"));
    const end = () => {
      counter.current = 0;
      setDragging(false);
    };
    const onDragEnter = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      counter.current += 1;
      setDragging(!locked);
    };
    const onDragOver = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = "copy";
    };
    const onDragLeave = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      counter.current = Math.max(0, counter.current - 1);
      if (counter.current === 0) setDragging(false);
    };
    const onDropped = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      end();
      const dropped = Array.from(e.dataTransfer?.files ?? []);
      if (dropped.length > 0) live.current(dropped);
    };
    target.addEventListener("dragenter", onDragEnter);
    target.addEventListener("dragover", onDragOver);
    target.addEventListener("dragleave", onDragLeave);
    target.addEventListener("drop", onDropped);
    return () => {
      target.removeEventListener("dragenter", onDragEnter);
      target.removeEventListener("dragover", onDragOver);
      target.removeEventListener("dragleave", onDragLeave);
      target.removeEventListener("drop", onDropped);
      end();
    };
  }, [ref, locked]);
  return dragging;
}

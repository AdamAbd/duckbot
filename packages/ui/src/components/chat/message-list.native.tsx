import { useEffect, useImperativeHandle, useRef } from "react";
import { cn } from "../../lib/rn";
import {
  useNativeScroller,
  MessageScroller,
  MessageScrollerButton,
  MessageScrollerContent,
  MessageScrollerItem,
  MessageScrollerProvider,
  MessageScrollerViewport,
} from "../ui/message-scroller.native";
import type { MessageListProps } from "./message-list.types";

/** Mobile: 358 column, 24 px between turns, sticks to the end, round jump button when scrolled up. */
export function MessageList(props: MessageListProps) {
  return (
    <MessageScrollerProvider autoScroll={!props.onEndReached} defaultScrollPosition={props.startAt ?? "end"}>
      <ThreadViewport {...props} />
    </MessageScrollerProvider>
  );
}

function ThreadViewport({
  items,
  headerCount = 0,
  compact,
  waitingForDetails,
  onStartReached,
  onEndReached,
  label,
  footer,
  className,
  onViewChange,
  handleRef,
  hideScrollButton,
  startAt = "end",
}: MessageListProps) {
  const scroller = useNativeScroller();
  const bounds = useRef(new Map<string, { y: number; height: number }>());
  const viewport = useRef({ top: 0, height: 0 });
  const pendingTarget = useRef<string | null>(null);
  const last = useRef("");
  const anchor = useRef<{ id: string; offset: number } | null>(null);
  const report = (scroll = false, atEnd = scroller.atEnd) => {
    const { top, height } = viewport.current;
    if (!height || !onViewChange) return;
    const visibleIds = items
      .filter(({ id }) => {
        const row = bounds.current.get(id);
        return row && row.y < top + height && row.y + row.height > top;
      })
      .map((i) => i.id);
    if (scroll || (waitingForDetails && !anchor.current)) {
      const id = headerCount
        ? visibleIds.find((id) => !items.slice(0, headerCount).some((item) => item.id === id))
        : visibleIds[0];
      const row = id && bounds.current.get(id);
      anchor.current = id && row && !atEnd ? { id, offset: row.y - top } : null;
    }
    const key = JSON.stringify([atEnd, visibleIds]);
    if (last.current === key) return;
    last.current = key;
    onViewChange({ visibleIds, atEnd });
  };
  useEffect(() => {
    const ids = new Set(items.map((i) => i.id));
    for (const id of bounds.current.keys()) if (!ids.has(id)) bounds.current.delete(id);
    report();
  });
  useImperativeHandle(handleRef, () => ({
    scrollToEnd: () => {
      pendingTarget.current = null;
      scroller.scrollToEnd();
    },
    scrollToItem(id) {
      const row = bounds.current.get(id);
      pendingTarget.current = row ? null : id;
      if (row) scroller.scrollToRow(row.y);
    },
  }));

  return (
    <MessageScroller className={cn("min-h-0 flex-1", className)}>
      <MessageScrollerViewport
        aria-label={label}
        onViewport={(top, height, atEnd) => {
          viewport.current = { top: top ?? viewport.current.top, height };
          report(true, atEnd);
          if (top !== undefined && top <= 48 && !atEnd) onStartReached?.();
          else if (top !== undefined && atEnd) onEndReached?.();
        }}
      >
        <MessageScrollerContent className={cn("w-full items-center px-4 py-4", compact ? "gap-4" : "gap-6")}>
          {items.map((item, index) => (
            <MessageScrollerItem
              key={item.id}
              onLayout={({ nativeEvent }) => {
                if (pendingTarget.current === item.id) {
                  pendingTarget.current = null;
                  scroller.scrollToRow(nativeEvent.layout.y);
                } else if (anchor.current?.id === item.id && bounds.current.has(item.id)) {
                  scroller.ref.current?.scrollTo({
                    y: Math.max(0, nativeEvent.layout.y - anchor.current.offset),
                    animated: false,
                  });
                  if (!waitingForDetails) anchor.current = null;
                }
                bounds.current.set(item.id, nativeEvent.layout);
                report();
              }}
              // A short chat starts directly above the Composer.
              className={cn("w-full max-w-mobile-content", index === 0 && startAt === "end" && "mt-auto")}
            >
              {item.node}
            </MessageScrollerItem>
          ))}
        </MessageScrollerContent>
      </MessageScrollerViewport>
      {!hideScrollButton && <MessageScrollerButton variant="outline" className="rounded-full shadow-md" />}
      {footer}
    </MessageScroller>
  );
}

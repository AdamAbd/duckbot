import { cn } from "../../lib/cn";
import { useEffect, useImperativeHandle, useRef } from "react";
import {
  MessageScroller,
  MessageScrollerButton,
  MessageScrollerContent,
  MessageScrollerItem,
  MessageScrollerProvider,
  MessageScrollerViewport,
  useMessageScroller,
  useMessageScrollerScrollable,
  useMessageScrollerVisibility,
} from "../ui/message-scroller";
import type { MessageListProps } from "./message-list.types";

/** Reports visibility and wires the imperative handle (inside the scroller context). */
function ViewReporter({ onViewChange, handleRef }: Pick<MessageListProps, "onViewChange" | "handleRef">) {
  const { visibleMessageIds } = useMessageScrollerVisibility();
  const scrollable = useMessageScrollerScrollable();
  const scroller = useMessageScroller();
  const atEnd = !scrollable.end;
  const key = `${visibleMessageIds.join(",")}|${atEnd}`;
  const last = useRef("");
  const callback = useRef(onViewChange);
  callback.current = onViewChange;
  useEffect(() => {
    if (key === last.current) return;
    last.current = key;
    callback.current?.({ visibleIds: visibleMessageIds, atEnd });
  }, [key, visibleMessageIds, atEnd]);
  useImperativeHandle(
    handleRef,
    () => ({
      scrollToItem: (id) => void scroller.scrollToMessage(id, { align: "center", behavior: "smooth" }),
      scrollToEnd: () => void scroller.scrollToEnd({ behavior: "smooth" }),
    }),
    [scroller],
  );
  return null;
}

export function MessageList({
  items,
  compact,
  label,
  startAt = "end",
  footer,
  onViewChange,
  hideScrollButton = false,
  handleRef,
  className,
}: MessageListProps) {
  return (
    <MessageScrollerProvider autoScroll defaultScrollPosition={startAt}>
      <MessageScroller className={cn("min-h-0 flex-1", className)}>
        <MessageScrollerViewport aria-label={label}>
          {/* The 640 px column, and 16 px on each side of them in a narrow window. */}
          <MessageScrollerContent className={cn("mx-auto w-full max-w-[672px] px-4 py-4", compact ? "gap-4" : "gap-6")}>
            {items.map((item) => (
              <MessageScrollerItem
                key={item.id}
                messageId={item.id}
                className={startAt === "end" ? "first:mt-auto" : undefined}
              >
                {item.node}
              </MessageScrollerItem>
            ))}
          </MessageScrollerContent>
        </MessageScrollerViewport>
        {hideScrollButton ? null : <MessageScrollerButton variant="outline" className="rounded-full shadow-md" />}
        {footer}
        {onViewChange || handleRef ? <ViewReporter onViewChange={onViewChange} handleRef={handleRef} /> : null}
      </MessageScroller>
    </MessageScrollerProvider>
  );
}

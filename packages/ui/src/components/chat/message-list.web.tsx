import { cn } from "../../lib/cn";
import { Component, createRef, type ReactNode, useEffect, useImperativeHandle, useRef } from "react";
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
      scrollToItem: (id, instant) =>
        void scroller.scrollToMessage(id, { align: "center", behavior: instant ? "instant" : "smooth" }),
      scrollToEnd: () => void scroller.scrollToEnd({ behavior: "smooth" }),
    }),
    [scroller],
  );
  return null;
}

type ViewportProps = Pick<MessageListProps, "onStartReached" | "onEndReached"> & {
  first: string | undefined;
  headerCount: number;
  waiting: boolean;
  label: string;
  children: ReactNode;
};
type Anchor = { message: Element; top: number } | null;

// Read the old layout before React inserts the Worked Traces. At the end, the scroller follows the latest reply.
class ThreadViewport extends Component<ViewportProps> {
  private viewport = createRef<HTMLDivElement>();
  // Centering a link and resizing the window can emit scroll events at either edge.
  private reading = false;
  private startReading = () => {
    this.reading = true;
  };

  override getSnapshotBeforeUpdate(previous: ViewportProps): Anchor {
    const view = this.viewport.current;
    if (
      (previous.first === this.props.first && (!previous.waiting || this.props.waiting)) ||
      !view ||
      view.scrollTop + view.clientHeight >= view.scrollHeight - 1
    )
      return null;
    const top = view.getBoundingClientRect().top;
    let skip = previous.headerCount;
    const selector = previous.headerCount ? '[data-slot="message-scroller-item"]' : '[data-slot="chat-message"]';
    for (const message of view.querySelectorAll(selector)) {
      if (skip-- > 0) continue;
      const rect = message.getBoundingClientRect();
      if (rect.bottom > top) return { message, top: rect.top };
    }
    return null;
  }

  override componentDidUpdate(_previous: ViewportProps, _state: unknown, anchor: Anchor) {
    if (anchor?.message.isConnected && this.viewport.current)
      this.viewport.current.scrollTop += anchor.message.getBoundingClientRect().top - anchor.top;
  }

  override render() {
    return (
      <MessageScrollerViewport
        ref={this.viewport}
        aria-label={this.props.label}
        onWheel={this.startReading}
        onPointerDown={this.startReading}
        onKeyDown={this.startReading}
        onScroll={(e) => {
          if (!this.reading && this.props.onEndReached) return;
          const view = e.currentTarget;
          if (view.scrollTop <= 48 && view.scrollHeight > view.clientHeight) this.props.onStartReached?.();
          else if (view.scrollTop + view.clientHeight >= view.scrollHeight - 48) this.props.onEndReached?.();
        }}
      >
        {this.props.children}
      </MessageScrollerViewport>
    );
  }
}

export function MessageList({
  items,
  headerCount = 0,
  compact,
  waitingForDetails = false,
  onStartReached,
  onEndReached,
  label,
  startAt = "end",
  footer,
  onViewChange,
  hideScrollButton = false,
  handleRef,
  className,
}: MessageListProps) {
  return (
    <MessageScrollerProvider autoScroll={!onEndReached} defaultScrollPosition={startAt}>
      <MessageScroller className={cn("min-h-0 flex-1", className)}>
        <ThreadViewport
          headerCount={headerCount}
          first={items[headerCount]?.id}
          onStartReached={onStartReached}
          onEndReached={onEndReached}
          waiting={waitingForDetails}
          label={label}
        >
          {/* The 640 px column, and 16 px on each side of them in a narrow window. */}
          <MessageScrollerContent className={cn("mx-auto w-full max-w-[672px] px-4 py-4", compact ? "gap-4" : "gap-6")}>
            {items.map((item, index) => (
              <MessageScrollerItem
                key={item.id}
                messageId={item.id}
                style={onEndReached || index < headerCount ? { contentVisibility: "visible" } : undefined}
                className={startAt === "end" ? "first:mt-auto" : undefined}
              >
                {item.node}
              </MessageScrollerItem>
            ))}
          </MessageScrollerContent>
        </ThreadViewport>
        {hideScrollButton ? null : <MessageScrollerButton variant="outline" className="rounded-full shadow-md" />}
        {footer}
        {onViewChange || handleRef ? <ViewReporter onViewChange={onViewChange} handleRef={handleRef} /> : null}
      </MessageScroller>
    </MessageScrollerProvider>
  );
}

import { cn } from "../../lib/rn";
import {
  MessageScroller,
  MessageScrollerButton,
  MessageScrollerContent,
  MessageScrollerItem,
  MessageScrollerProvider,
  MessageScrollerViewport,
} from "../ui/message-scroller.native";
import type { MessageListProps } from "./message-list.types";

/** Mobile: 358 column, 24 px between turns, sticks to the end, round jump button when scrolled up. */
/** `onViewChange`, `handleRef` and `hideScrollButton` are web-only for now (native keeps the round button). */
export function MessageList({ items, label, startAt = "end", footer, className }: MessageListProps) {
  return (
    <MessageScrollerProvider autoScroll defaultScrollPosition={startAt}>
      <MessageScroller className={cn("min-h-0 flex-1", className)}>
        <MessageScrollerViewport aria-label={label}>
          <MessageScrollerContent className="w-full items-center gap-6 px-4 py-4">
            {items.map((item) => (
              <MessageScrollerItem key={item.id} className="w-full max-w-mobile-content">
                {item.node}
              </MessageScrollerItem>
            ))}
          </MessageScrollerContent>
        </MessageScrollerViewport>
        <MessageScrollerButton variant="outline" className="rounded-full shadow-md" />
        {footer}
      </MessageScroller>
    </MessageScrollerProvider>
  );
}

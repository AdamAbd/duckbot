/**
 * Native message scroller: a `ScrollView` that opens at the end, sticks to the end while new
 * content arrives (if the reader is near the end) and shows a round jump button otherwise.
 * Same exports as the web `@shadcn/react/message-scroller` wrapper.
 */
import { ArrowDownIcon } from "lucide-react-native";
import * as React from "react";
import {
  ScrollView,
  View,
  type LayoutChangeEvent,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from "react-native";
import { Icon, cn, textChildren, type BoxProps } from "../../lib/rn";
import { Button } from "./button.native";

const NEAR_END = 48;

interface ScrollerState {
  atStart: boolean;
  atEnd: boolean;
  autoScroll: boolean;
  scrollToEnd: (animated?: boolean) => void;
  scrollToRow: (y: number) => void;
  scrollToStart: (animated?: boolean) => void;
  ref: React.RefObject<React.ComponentRef<typeof ScrollView> | null>;
  onScroll: (e: NativeSyntheticEvent<NativeScrollEvent>) => void;
  onScrollBeginDrag: () => void;
  onScrollEnd: () => void;
  onContentSizeChange: () => void;
  onLayout: (e: LayoutChangeEvent) => void;
}

const ScrollerContext = React.createContext<ScrollerState | null>(null);

function useScroller(): ScrollerState {
  const ctx = React.useContext(ScrollerContext);
  if (!ctx) throw new Error("MessageScroller parts must be inside MessageScrollerProvider");
  return ctx;
}

function MessageScrollerProvider({
  children,
  autoScroll = true,
  defaultScrollPosition = "end",
}: BoxProps & { autoScroll?: boolean; defaultScrollPosition?: "start" | "end" }) {
  const ref = React.useRef<React.ComponentRef<typeof ScrollView>>(null);
  const [atStart, setAtStart] = React.useState(defaultScrollPosition === "start");
  const [atEnd, setAtEnd] = React.useState(defaultScrollPosition === "end");
  // "Pinned" is the reader's intent, changed only by their own scrolling (or the jump button). Layout
  // changes (keyboard, `@` picker, docked cards) fire clamped scroll events on Android that would
  // otherwise unpin the list and leave it parked mid-thread or past the end (seen on device).
  const pinned = React.useRef(defaultScrollPosition === "end");
  const touching = React.useRef(false);
  const ctx = React.useMemo<ScrollerState>(() => {
    // After layout settles: scrolling inside onLayout/onContentSizeChange uses stale sizes on Android.
    const stick = () =>
      requestAnimationFrame(() => {
        if (pinned.current) ref.current?.scrollToEnd({ animated: false });
      });
    return {
      atStart,
      atEnd,
      autoScroll,
      ref,
      scrollToEnd: (animated = true) => {
        pinned.current = true;
        ref.current?.scrollToEnd({ animated });
      },
      scrollToRow: (y) => {
        pinned.current = false;
        ref.current?.scrollTo({ y: Math.max(0, y - 16), animated: true });
      },
      scrollToStart: (animated = true) => {
        pinned.current = false;
        ref.current?.scrollTo({ y: 0, animated });
      },
      onScroll: ({ nativeEvent: { contentOffset, contentSize, layoutMeasurement } }) => {
        const end = contentOffset.y + layoutMeasurement.height >= contentSize.height - NEAR_END;
        if (touching.current) pinned.current = end;
        setAtEnd(end);
        setAtStart(contentOffset.y <= NEAR_END);
      },
      onScrollBeginDrag: () => {
        touching.current = true;
      },
      onScrollEnd: () => {
        touching.current = false;
      },
      onContentSizeChange: () => {
        if (autoScroll) stick();
      },
      onLayout: stick,
    };
  }, [atStart, atEnd, autoScroll]);
  return <ScrollerContext.Provider value={ctx}>{children}</ScrollerContext.Provider>;
}

function MessageScroller({ className, children }: BoxProps) {
  return <View className={cn("relative min-h-0 flex-1 flex-col overflow-hidden", className)}>{children}</View>;
}

export function useNativeScroller() {
  return useScroller();
}

function MessageScrollerViewport({
  className,
  children,
  onViewport,
}: BoxProps & { onViewport?: (offset: number | undefined, height: number, atEnd?: boolean) => void }) {
  const s = useScroller();
  return (
    <ScrollView
      ref={s.ref}
      className={cn("min-h-0 flex-1", className)}
      contentContainerClassName="grow"
      onScroll={(event) => {
        s.onScroll(event);
        const { contentOffset, layoutMeasurement, contentSize } = event.nativeEvent;
        onViewport?.(
          contentOffset.y,
          layoutMeasurement.height,
          contentOffset.y + layoutMeasurement.height >= contentSize.height - NEAR_END,
        );
      }}
      scrollEventThrottle={32}
      onScrollBeginDrag={s.onScrollBeginDrag}
      onMomentumScrollBegin={s.onScrollBeginDrag}
      onMomentumScrollEnd={s.onScrollEnd}
      onScrollEndDrag={s.onScrollEnd}
      onContentSizeChange={s.onContentSizeChange}
      onLayout={(event) => {
        s.onLayout(event);
        onViewport?.(undefined, event.nativeEvent.layout.height);
      }}
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="interactive"
    >
      {children}
    </ScrollView>
  );
}

function MessageScrollerContent({ className, children }: BoxProps) {
  // Not `min-h-full` (web): inside a ScrollView a percentage min-height resolves against a stale
  // viewport on Android and leaves blank space after the last message. The content container grows.
  return <View className={cn("grow flex-col gap-8", className)}>{children}</View>;
}

function MessageScrollerItem({
  className,
  children,
  onLayout,
}: BoxProps & { onLayout?: (event: LayoutChangeEvent) => void }) {
  return (
    <View onLayout={onLayout} className={cn("min-w-0 shrink-0", className)}>
      {textChildren(children)}
    </View>
  );
}

function MessageScrollerButton({
  className,
  children,
  direction = "end",
  variant = "secondary",
  size = "icon-sm",
}: BoxProps & { direction?: "start" | "end"; variant?: "secondary" | "outline"; size?: "icon-sm" | "icon" }) {
  const s = useScroller();
  const active = direction === "end" ? !s.atEnd : !s.atStart;
  if (!active) return null;
  return (
    <View
      pointerEvents="box-none"
      className={cn("absolute inset-x-0 items-center", direction === "end" ? "bottom-4" : "top-4")}
    >
      <Button
        variant={variant}
        size={size}
        aria-label={direction === "end" ? "Scroll to end" : "Scroll to start"}
        className={cn("border-border bg-background", className)}
        onPress={() => (direction === "end" ? s.scrollToEnd() : s.scrollToStart())}
      >
        {children ?? <Icon as={ArrowDownIcon} className={direction === "start" ? "rotate-180" : undefined} />}
      </Button>
    </View>
  );
}

function useMessageScroller() {
  const { scrollToEnd, scrollToStart, autoScroll } = useScroller();
  return { scrollToEnd, scrollToStart, autoScroll };
}

function useMessageScrollerScrollable() {
  const { atStart, atEnd } = useScroller();
  return { canScrollToStart: !atStart, canScrollToEnd: !atEnd };
}

function useMessageScrollerVisibility() {
  const { atStart, atEnd } = useScroller();
  return { atStart, atEnd };
}

export {
  MessageScroller,
  MessageScrollerButton,
  MessageScrollerContent,
  MessageScrollerItem,
  MessageScrollerProvider,
  MessageScrollerViewport,
  useMessageScroller,
  useMessageScrollerScrollable,
  useMessageScrollerVisibility,
};

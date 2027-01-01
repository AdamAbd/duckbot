/**
 * Mobile app shell (Figma lanes L/M/N). One screen: Top Bar (avatar or Back), content, then the
 * raised tab bar or the Composer. The right panel (Bot Panel, Thread Panel) covers the screen.
 */
import { ChevronLeft, X } from "lucide-react-native";
import * as React from "react";
import { KeyboardAvoidingView, ScrollView, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Icon, Text, cn } from "../../lib/rn";
import { ShellContext, type ShellState } from "../../lib/rn-shell";
import { Button } from "../ui/button.native";
import type { AppShellProps, ColumnProps, PageContentProps, RightPanelProps } from "./app-shell.types";
import { TopBar } from "./top-bar.native";

/** The space between the tab bar and the system bar of Android or the home indicator of iOS. */
const TAB_BAR_GAP = 6;
/** `h-13` in `MobileTabBar`. */
const TAB_BAR_HEIGHT = 52;

/** The end of a page that scrolls: its last item stops above the tab bar. */
export function TabBarSpace() {
  const { bottom } = useSafeAreaInsets();
  const hasTabBar = React.useContext(ShellContext)?.hasTabBar;
  return hasTabBar ? <View style={{ height: bottom + TAB_BAR_GAP + TAB_BAR_HEIGHT }} /> : null;
}

export function AppShell({ topBar, children, composer, rightPanel, tabBar, account, className }: AppShellProps) {
  const { top, bottom } = useSafeAreaInsets();
  // The keyboard moves the Composer, so the two are never on one page.
  const hasTabBar = Boolean(tabBar) && !composer;
  const shell = React.useMemo<ShellState>(() => ({ account, hasTabBar }), [account, hasTabBar]);
  return (
    <ShellContext.Provider value={shell}>
      <View className="flex-1">
        {/* With a tab bar, the page also scrolls behind the system bar (`TabBarSpace`). */}
        {/* Use the mounted provider on the first frame. A new native safe area view starts with zero insets. */}
        <View
          aria-hidden={Boolean(rightPanel)}
          style={{ paddingTop: top, paddingBottom: hasTabBar ? 0 : bottom }}
          className={cn("flex-1 bg-background", className)}
        >
          {/* Expo is edge to edge on Android: the window no longer resizes, so `padding` on both platforms. */}
          <KeyboardAvoidingView behavior="padding" className="flex-1">
            {topBar ?? <TopBar />}
            <View className="min-h-0 flex-1 flex-col">{children}</View>
            {composer ? <View className="shrink-0 px-4 pt-2 pb-2">{composer}</View> : null}
          </KeyboardAvoidingView>
        </View>
        {/* Not in the KeyboardAvoidingView: the keyboard covers the tab bar and does not lift it. */}
        {hasTabBar ? (
          <View
            aria-hidden={Boolean(rightPanel)}
            pointerEvents="box-none"
            className="absolute inset-x-0 bottom-0 px-4"
            style={{ paddingBottom: bottom + TAB_BAR_GAP }}
          >
            {tabBar}
          </View>
        ) : null}
        {/* Covers the whole screen, so it needs its own insets and keyboard padding (an absolute child of the
          padded shell would sit under the status bar). */}
        {rightPanel ? (
          <View style={{ paddingTop: top, paddingBottom: bottom }} className="absolute inset-0 bg-background">
            <KeyboardAvoidingView behavior="padding" className="flex-1">
              {rightPanel}
            </KeyboardAvoidingView>
          </View>
        ) : null}
      </View>
    </ShellContext.Provider>
  );
}

/** The centred content column: 358 (`size/mobile-content`) on mobile. */
export function Column({ children, className }: ColumnProps) {
  return <View className={cn("mx-auto w-full max-w-mobile-content flex-col gap-4", className)}>{children}</View>;
}

const PageScroll = React.createContext<React.RefObject<React.ComponentRef<typeof ScrollView> | null> | null>(null);

/** Measure against the scroll content, including all section headers and variable card heights. */
export function PageTarget({ children }: Pick<ColumnProps, "children">) {
  const scroll = React.useContext(PageScroll);
  const card = React.useRef<React.ComponentRef<typeof View>>(null);
  const [phase, setPhase] = React.useState<"waiting" | "active" | "done">("waiting");
  React.useEffect(() => {
    if (phase !== "active") return;
    const timer = setTimeout(() => setPhase("done"), 4000);
    return () => clearTimeout(timer);
  }, [phase]);
  return (
    <View
      ref={card}
      collapsable={false}
      onLayout={() => {
        const page = scroll?.current;
        const content = page?.getInnerViewRef();
        if (!page || !content || phase !== "waiting") return;
        card.current?.measureLayout(content, (_, y) => {
          if (!card.current) return;
          setPhase("active");
          page.scrollTo({ y: Math.max(0, y - 16), animated: false });
        });
      }}
    >
      {children}
      {phase === "active" ? (
        <View pointerEvents="none" className="absolute -inset-1 rounded-surface border-2 border-ring" />
      ) : null}
    </View>
  );
}

/** Scrolling content area (16 px sides on mobile) around the column. */
export function PageContent({ children, className, fill = false }: PageContentProps) {
  const scroll = React.useRef<React.ComponentRef<typeof ScrollView>>(null);
  if (fill)
    return (
      <View className="min-h-0 flex-1 px-4 pt-4">
        <Column className={cn(className, "min-h-0 flex-1")}>{children}</Column>
      </View>
    );
  return (
    <ScrollView
      ref={scroll}
      className="min-h-0 flex-1"
      contentContainerClassName="px-4 py-4"
      keyboardShouldPersistTaps="handled"
    >
      <PageScroll.Provider value={scroll}>
        <Column className={cn("flex-col gap-6", className)}>{children}</Column>
      </PageScroll.Provider>
      <TabBarSpace />
    </ScrollView>
  );
}

/** Mobile: the right panel is a full screen with the same header, body and footer. */
export function RightPanel({
  title,
  description,
  header,
  onClose,
  onBack,
  children,
  footer,
  className,
}: RightPanelProps) {
  return (
    <View className={cn("flex-1 flex-col bg-background", className)}>
      {header ?? (
        <View className="h-14 shrink-0 flex-row items-center gap-2 px-2">
          {onBack ? (
            <Button variant="ghost" size="icon" aria-label="Back" onPress={onBack}>
              <Icon as={ChevronLeft} />
            </Button>
          ) : null}
          <View className={cn("min-w-0 flex-1 flex-col", !onBack && "pl-2")}>
            {title ? (
              <Text role="heading" numberOfLines={1} className="font-medium">
                {title}
              </Text>
            ) : null}
            {description ? (
              <Text numberOfLines={1} className="text-muted-foreground">
                {description}
              </Text>
            ) : null}
          </View>
          {onClose ? (
            <Button variant="ghost" size="icon" aria-label="Close" onPress={onClose}>
              <Icon as={X} />
            </Button>
          ) : null}
        </View>
      )}
      <ScrollView className="min-h-0 flex-1" keyboardShouldPersistTaps="handled">
        {children}
      </ScrollView>
      {footer ? <View className="shrink-0 p-4">{footer}</View> : null}
    </View>
  );
}

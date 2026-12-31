import {
  Copy,
  ListChecks,
  Pencil,
  RefreshCw,
  Reply,
  SmilePlus,
  TextCursor,
  Volume2,
  X,
  type LucideIcon,
} from "lucide-react-native";
import { useMemo, useRef, useState, type ComponentRef } from "react";
import {
  Animated,
  Modal,
  PanResponder,
  Pressable,
  TextInput,
  View,
  useWindowDimensions,
  type LayoutRectangle,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Icon, Text, cn } from "../../lib/rn";
import { Button } from "../ui/button.native";
import { Drawer, DrawerContent } from "../ui/drawer.native";
import { EmojiPicker } from "./emoji-picker.native";
import type { MessageActionId, MessageActionsProps, MessageSelectionProps } from "./message-actions.types";

const ICONS: Record<MessageActionId, LucideIcon> = {
  react: SmilePlus,
  reply: Reply,
  copy: Copy,
  "copy-part": TextCursor,
  "select-text": TextCursor,
  "read-aloud": Volume2,
  edit: Pencil,
  steps: ListChecks,
  retry: RefreshCw,
};

const LIFTED_HEIGHT = 300;
const ROW_HEIGHT = 44;
const QUICK_HEIGHT = 60;
/** A swipe to the right that goes this far starts a reply. */
const SWIPE_REPLY = 56;
const SWIPE_MAX = 72;

/** The message follows the finger to the right, and goes back. Up and down still scroll the thread. */
function useSwipe(onSwipe: (() => void) | undefined) {
  const [x] = useState(() => new Animated.Value(0));
  const live = useRef(onSwipe);
  live.current = onSwipe;
  const swipe = useMemo(() => {
    const back = () => Animated.spring(x, { toValue: 0, useNativeDriver: true }).start();
    return PanResponder.create({
      onMoveShouldSetPanResponder: (_event, { dx, dy }) => Boolean(live.current) && dx > 12 && dx > 2 * Math.abs(dy),
      onPanResponderMove: (_event, { dx }) => x.setValue(Math.min(SWIPE_MAX, Math.max(0, dx))),
      onPanResponderRelease: (_event, { dx }) => {
        back();
        if (dx >= SWIPE_REPLY) live.current?.();
      },
      onPanResponderTerminate: back,
    });
  }, [x]);
  return { x, handlers: swipe.panHandlers };
}

/** Press and hold: the message lifts, the page dims, and the menu shows below. Touch has no bar and no More menu. */
export function MessageActions({
  sender,
  actions,
  reactions = [],
  children,
  className,
  text = "",
}: MessageActionsProps) {
  const bubble = useRef<ComponentRef<typeof View>>(null);
  const [rect, setRect] = useState<LayoutRectangle | null>(null);
  const [selecting, setSelecting] = useState(false);
  const [allEmojis, setAllEmojis] = useState(false);
  const range = useRef<{ start: number; end: number } | null>(null);
  const window = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const bot = sender === "bot";
  const rows = actions.filter(
    (a) => a.places.includes(selecting ? "selection" : "touch") && (a.id !== "select-text" || text),
  );
  const picker = actions.find((a) => a.picker)?.picker;
  const quick = selecting ? undefined : picker;
  const reply = actions.find((a) => a.id === "reply")?.onAction;
  const { x, handlers } = useSwipe(reply && (() => reply()));

  const close = () => {
    setRect(null);
    setSelecting(false);
    range.current = null;
  };
  const lift = () => {
    if (picker || actions.some((a) => a.places.includes("touch")))
      bubble.current?.measureInWindow((x, y, width, height) => setRect({ x, y, width, height }));
  };
  const above = quick ? QUICK_HEIGHT : 0;
  const menuHeight = above + rows.length * ROW_HEIGHT + 16;
  const height = Math.min(rect?.height ?? 0, LIFTED_HEIGHT);
  const top = Math.max(
    insets.top + 16,
    selecting
      ? insets.top + 72
      : Math.min((rect?.y ?? 0) - above, window.height - insets.bottom - 16 - height - menuHeight),
  );

  return (
    <View className={cn("max-w-full", bot ? "self-start" : "self-end", className)}>
      <View ref={bubble} collapsable={false}>
        <Animated.View {...handlers} style={{ transform: [{ translateX: x }] }}>
          <Pressable
            className={rect ? "opacity-0" : undefined}
            onLongPress={lift}
            accessibilityActions={[{ name: "longpress", label: "Message actions" }]}
            onAccessibilityAction={lift}
          >
            {children}
          </Pressable>
        </Animated.View>
      </View>
      {reactions.length > 0 ? (
        <View className={cn("-mt-2.5 flex-row flex-wrap gap-1", bot ? "ml-3 self-start" : "mr-3.5 self-end")}>
          {reactions.map(({ emoji, label, mine, waiting, count }) => (
            <Pressable
              key={mine ? "mine" : emoji}
              disabled={!mine || !picker}
              onPress={() => picker?.onPick(emoji)}
              hitSlop={10}
              role={mine && picker ? "button" : "img"}
              aria-label={mine && picker ? `${label}. Remove` : label}
              className={cn(
                "min-h-5.75 flex-row items-center justify-center gap-1 rounded-full border border-border bg-popover px-2 shadow-solid-raised",
                mine && count && "border-foreground",
                waiting && "opacity-50",
              )}
            >
              <Text className="text-sm">{emoji}</Text>
              {count && count > 1 ? <Text className="text-xs">{count}</Text> : null}
            </Pressable>
          ))}
        </View>
      ) : null}
      {picker && allEmojis ? (
        <Drawer open={allEmojis} onOpenChange={setAllEmojis}>
          <DrawerContent>
            <EmojiPicker
              {...picker}
              onPick={(emoji) => {
                picker.onPick(emoji);
                setAllEmojis(false);
              }}
              className="h-[60vh] px-6 pt-5 pb-2"
            />
          </DrawerContent>
        </Drawer>
      ) : null}
      {rect ? (
        <Modal
          visible
          transparent
          statusBarTranslucent
          navigationBarTranslucent
          animationType="fade"
          onRequestClose={close}
        >
          <View className="flex-1 bg-alpha-black-10">
            <Pressable accessibilityLabel="Close" className="absolute inset-0" onPress={close} />
            {selecting ? (
              <View className="absolute right-4" style={{ top: insets.top + 12 }}>
                <Button
                  variant="outline"
                  size="icon"
                  aria-label="Close"
                  className="size-11 rounded-full"
                  onPress={close}
                >
                  <Icon as={X} />
                </Button>
              </View>
            ) : null}
            <View
              className={cn("absolute gap-2", bot ? "items-start" : "items-end")}
              style={{ top, ...(bot ? { left: rect.x } : { right: window.width - rect.x - rect.width }) }}
            >
              {quick ? (
                <View
                  role="toolbar"
                  aria-label="Quick reactions"
                  className="max-w-full flex-row gap-1 rounded-full border border-border bg-popover p-1 shadow-solid-menu"
                >
                  {quick.quick.map((emoji) => (
                    <Pressable
                      key={emoji}
                      role="button"
                      aria-label={`React ${emoji}`}
                      aria-selected={emoji === quick.selected}
                      onPress={() => {
                        quick.onPick(emoji);
                        close();
                      }}
                      className={cn(
                        "size-11 shrink items-center justify-center rounded-full active:bg-accent",
                        emoji === quick.selected && "bg-accent",
                      )}
                    >
                      <Text className="text-2xl">{emoji}</Text>
                    </Pressable>
                  ))}
                  <Pressable
                    role="button"
                    aria-label="All emojis"
                    onPress={() => {
                      close();
                      setAllEmojis(true);
                    }}
                    className="size-11 shrink items-center justify-center rounded-full active:bg-accent"
                  >
                    <Icon as={SmilePlus} className="size-5 text-muted-foreground" />
                  </Pressable>
                </View>
              ) : null}
              {selecting ? (
                // Only a text field tells which words are between the two handles. It opens no keyboard.
                <TextInput
                  multiline
                  autoFocus
                  value={text}
                  showSoftInputOnFocus={false}
                  caretHidden
                  selectTextOnFocus
                  accessibilityLabel="Select text"
                  onSelectionChange={(e) => {
                    range.current = e.nativeEvent.selection;
                  }}
                  className={cn(
                    "rounded-bubble px-3 py-2.5 text-sm",
                    bot ? "bg-secondary text-foreground" : "bg-primary text-primary-foreground",
                  )}
                  style={{ width: Math.max(rect.width, 200), maxHeight: window.height * 0.6 }}
                />
              ) : (
                <View
                  className="overflow-hidden rounded-bubble"
                  // The modal rounds text bounds again. Leave one dp so the last word stays on its line.
                  style={{ width: Math.ceil(rect.width) + 1, maxHeight: LIFTED_HEIGHT }}
                >
                  {children}
                </View>
              )}
              <View
                className={cn(
                  "w-55 rounded-surface border border-border bg-popover p-1 shadow-solid-menu",
                  rows.length === 0 && "hidden",
                )}
              >
                {rows.map((action) => (
                  <Pressable
                    key={action.id}
                    role="button"
                    className="h-11 flex-row items-center gap-3 rounded-control px-3 active:bg-accent"
                    onPress={() => {
                      if (action.id === "select-text") return setSelecting(true);
                      const at = range.current;
                      const words = selecting && at && at.end > at.start ? text.slice(at.start, at.end) : undefined;
                      action.onAction?.(words ? { text: words } : undefined);
                      close();
                    }}
                  >
                    <Icon as={ICONS[action.id]} />
                    <Text className="font-medium">{action.label}</Text>
                  </Pressable>
                ))}
              </View>
            </View>
          </View>
        </Modal>
      ) : null}
    </View>
  );
}

/** On a phone, `Select text` in the message menu does this work. */
export function MessageSelection({ children }: MessageSelectionProps) {
  return <>{children}</>;
}

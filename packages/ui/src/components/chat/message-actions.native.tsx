import { Copy, ListChecks, Pencil, RefreshCw, TextCursor, X, type LucideIcon } from "lucide-react-native";
import { useRef, useState, type ComponentRef } from "react";
import { Modal, Pressable, TextInput, View, useWindowDimensions, type LayoutRectangle } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Icon, Text, cn } from "../../lib/rn";
import { Button } from "../ui/button.native";
import type { MessageActionId, MessageActionsProps, MessageSelectionProps } from "./message-actions.types";

const ICONS: Record<MessageActionId, LucideIcon> = {
  copy: Copy,
  "copy-part": TextCursor,
  "select-text": TextCursor,
  edit: Pencil,
  steps: ListChecks,
  retry: RefreshCw,
};

const LIFTED_HEIGHT = 300;
const ROW_HEIGHT = 44;

/** Press and hold: the message lifts, the page dims, and the menu shows below. Touch has no bar and no More menu. */
export function MessageActions({ sender, actions, children, className, text = "" }: MessageActionsProps) {
  const bubble = useRef<ComponentRef<typeof View>>(null);
  const [rect, setRect] = useState<LayoutRectangle | null>(null);
  const [selecting, setSelecting] = useState(false);
  const range = useRef<{ start: number; end: number } | null>(null);
  const window = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const bot = sender === "bot";
  const rows = actions.filter(
    (a) => a.places.includes(selecting ? "selection" : "touch") && (a.id !== "select-text" || text),
  );

  const close = () => {
    setRect(null);
    setSelecting(false);
    range.current = null;
  };
  const lift = () => {
    if (actions.some((a) => a.places.includes("touch")))
      bubble.current?.measureInWindow((x, y, width, height) => setRect({ x, y, width, height }));
  };
  const menuHeight = rows.length * ROW_HEIGHT + 16;
  const height = Math.min(rect?.height ?? 0, LIFTED_HEIGHT);
  const top = Math.max(
    insets.top + 16,
    selecting ? insets.top + 72 : Math.min(rect?.y ?? 0, window.height - insets.bottom - 16 - height - menuHeight),
  );

  return (
    <View ref={bubble} collapsable={false} className={cn("max-w-full", bot ? "self-start" : "self-end", className)}>
      <Pressable
        className={rect ? "opacity-0" : undefined}
        onLongPress={lift}
        accessibilityActions={[{ name: "longpress", label: "Message actions" }]}
        onAccessibilityAction={lift}
      >
        {children}
      </Pressable>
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
                  style={{ width: rect.width, maxHeight: LIFTED_HEIGHT }}
                >
                  {children}
                </View>
              )}
              <View className="w-55 rounded-surface border border-border bg-popover p-1 shadow-solid-menu">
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

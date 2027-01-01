import { Minimize2 } from "lucide-react-native";
import { Children, isValidElement } from "react";
import { FlatList, Modal, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Icon, Text, TextClassContext } from "../../lib/rn";
import { Button } from "../ui/button.native";
import type { OutputScrollProps, OutputWindowProps } from "./output-window.types";

export function OutputScroll({ children }: OutputScrollProps) {
  // Put the newest row at offset zero. A reader who scrolls back keeps the same rows as output arrives.
  const rows = Children.toArray(children).reverse();
  return (
    <TextClassContext.Provider value="text-primary-foreground dark:text-foreground">
      <FlatList
        inverted
        data={rows}
        keyExtractor={(row, index) => (isValidElement(row) && row.key != null ? row.key : String(index))}
        renderItem={({ item }) => <>{item}</>}
        maintainVisibleContentPosition={{ minIndexForVisible: 0, autoscrollToTopThreshold: 24 }}
        windowSize={5}
        accessibilityLabel="Run output"
        testID="run-output"
        className="min-h-0 flex-1 bg-primary dark:bg-background"
        contentContainerClassName="grow justify-end px-6 py-7.5"
      />
    </TextClassContext.Provider>
  );
}

export function OutputWindow({ title, description, status, actions, children, onClose }: OutputWindowProps) {
  const insets = useSafeAreaInsets();
  return (
    <Modal visible onRequestClose={onClose} statusBarTranslucent navigationBarTranslucent>
      <View
        className="flex-1 gap-3 bg-[#d4d3ce] dark:bg-background"
        style={{
          paddingHorizontal: Math.max(16, insets.left, insets.right),
          paddingTop: Math.max(16, insets.top),
          paddingBottom: Math.max(20, insets.bottom),
        }}
      >
        <View className="min-h-0 w-full max-w-[620px] flex-1 self-center overflow-hidden rounded-xl bg-muted shadow-xl">
          <View className="min-h-6.5 flex-row items-center justify-center">
            <View className="absolute left-3.5 flex-row gap-1.5">
              {[0, 1, 2].map((i) => (
                <View key={i} className="size-2.5 rounded-full bg-foreground/20" />
              ))}
            </View>
            <Text role="heading" accessibilityHint={description} className="text-xs font-medium text-muted-foreground">
              {title}
            </Text>
          </View>
          {children}
        </View>
        <View className="flex-row items-center gap-2">
          <View className="flex-1">{status}</View>
          <View className="flex-row items-center">{actions}</View>
          <View className="flex-1 items-end">
            <Button
              variant="outline"
              size="icon"
              className="size-11 rounded-full shadow-lg"
              aria-label="Close"
              onPress={onClose}
            >
              <Icon as={Minimize2} size={18} />
            </Button>
          </View>
        </View>
      </View>
    </Modal>
  );
}

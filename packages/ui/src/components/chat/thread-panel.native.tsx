import { ScrollView, View } from "react-native";
import { cn } from "../../lib/rn";
import { TopBar } from "../shell/top-bar.native";
import type { ThreadPanelProps } from "./thread-panel.types";

/** Mobile: the Thread opens as a full screen (L7) with the reply Composer at the bottom. */
export function ThreadPanel({ paged, channel, onClose, actions, children, composer, className }: ThreadPanelProps) {
  return (
    <View className={cn("flex-1 bg-background", className)}>
      <TopBar identity={{ name: "Thread", detail: channel.replace(/^#/, "") }} onBack={onClose} actions={actions} />
      {paged ? (
        children
      ) : (
        <ScrollView
          className="min-h-0 flex-1"
          contentContainerClassName="grow px-4 py-4"
          keyboardShouldPersistTaps="handled"
        >
          <View className="w-full max-w-mobile-content grow justify-end gap-4 self-center">{children}</View>
        </ScrollView>
      )}
      {composer ? <View className="px-4 pt-2 pb-4">{composer}</View> : null}
    </View>
  );
}

import { View } from "react-native";
import { RightPanel } from "../shell/app-shell.native";
import type { ThreadPanelProps } from "./thread-panel.types";

/** Mobile: the Thread opens as a full screen (L7) with the reply Composer at the bottom. */
export function ThreadPanel({ channel, onClose, children, composer, className }: ThreadPanelProps) {
  return (
    <RightPanel title="Thread" description={channel} onClose={onClose} footer={composer} className={className}>
      <View className="px-4 py-2">
        <View className="w-full max-w-mobile-content flex-col gap-4 self-center">{children}</View>
      </View>
    </RightPanel>
  );
}

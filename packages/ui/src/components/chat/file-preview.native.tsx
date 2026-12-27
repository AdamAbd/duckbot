import { X } from "lucide-react-native";
import { ActivityIndicator, Image, Modal, ScrollView, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { COLOR, Icon, Text } from "../../lib/rn";
import { Button } from "../ui/button.native";
import type { FilePreviewProps } from "./attachment-tile.types";

function Content({ content, name, onRetry }: Pick<FilePreviewProps, "content" | "name" | "onRetry">) {
  if (content.kind === "image") {
    return (
      <Image source={{ uri: content.src }} accessibilityLabel={name} className="flex-1" resizeMode="contain" />
    );
  }
  if (content.kind === "text") {
    return (
      <ScrollView className="flex-1" contentContainerClassName="px-6 pb-6">
        <Text selectable className="font-mono">
          {content.text}
        </Text>
        {content.cut ? (
          <Text className="pt-4 text-muted-foreground">The preview shows only the first part.</Text>
        ) : null}
      </ScrollView>
    );
  }
  return (
    <View className="flex-1 items-center justify-center gap-3 p-6">
      {content.kind === "loading" ? (
        <ActivityIndicator size={20} color={COLOR.mutedForeground} />
      ) : (
        <Text>{content.kind === "error" ? content.message : "The phone app can't show a PDF yet."}</Text>
      )}
      {content.kind === "error" && onRetry ? (
        <Button variant="outline" size="sm" onPress={onRetry}>
          Try again
        </Button>
      ) : null}
    </View>
  );
}

/** The preview of one file (L47). Android Back and × close it. */
export function FilePreview({ open, onOpenChange, name, meta, content, onRetry }: FilePreviewProps) {
  const insets = useSafeAreaInsets();
  const close = () => onOpenChange(false);
  return (
    <Modal visible={open} animationType="slide" statusBarTranslucent navigationBarTranslucent onRequestClose={close}>
      <View className="flex-1 bg-background" style={{ paddingTop: insets.top, paddingBottom: insets.bottom }}>
        <View className="h-16 flex-row items-center gap-2 px-4">
          <Button variant="outline" size="icon" aria-label="Close" onPress={close} className="rounded-full">
            <Icon as={X} />
          </Button>
          <View className="min-w-0 flex-1 items-center pr-10">
            <Text numberOfLines={1} ellipsizeMode="middle" className="font-medium">
              {name}
            </Text>
            <Text className="text-xs text-muted-foreground">{meta}</Text>
          </View>
        </View>
        <Content content={content} name={name} onRetry={onRetry} />
      </View>
    </Modal>
  );
}

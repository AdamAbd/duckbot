import { Copy, Download, X } from "lucide-react-native";
import { ActivityIndicator, Image, Modal, ScrollView, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { COLOR, Icon, Text, cn } from "../../lib/rn";
import { Button } from "../ui/button.native";
import type { FilePreviewProps } from "./attachment-tile.types";

function Content({ content, name, onRetry }: Pick<FilePreviewProps, "content" | "name" | "onRetry">) {
  if (content.kind === "image") {
    return <Image source={{ uri: content.src }} accessibilityLabel={name} className="flex-1" resizeMode="contain" />;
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
        <Text>{content.kind === "error" ? content.message : null}</Text>
      )}
      {content.kind === "error" && onRetry ? (
        <Button variant="outline" size="sm" onPress={onRetry}>
          Try again
        </Button>
      ) : null}
    </View>
  );
}

/** The preview of one file (L47). A picture fills the page, so its size does not matter. Android Back and × close it. */
export function FilePreview({
  open,
  onOpenChange,
  name,
  meta,
  content,
  onDownload,
  onCopy,
  onRetry,
}: FilePreviewProps) {
  const insets = useSafeAreaInsets();
  const close = () => onOpenChange(false);
  return (
    <Modal visible={open} animationType="slide" statusBarTranslucent navigationBarTranslucent onRequestClose={close}>
      <View className="flex-1 bg-background" style={{ paddingTop: insets.top, paddingBottom: insets.bottom }}>
        <View className="h-16 flex-row items-center gap-2 px-4">
          <Button variant="outline" size="icon" aria-label="Close" onPress={close} className="rounded-full">
            <Icon as={X} />
          </Button>
          <View className={cn("min-w-0 flex-1 items-center", !onDownload && !onCopy && "pr-10")}>
            <Text numberOfLines={1} ellipsizeMode="middle" className="font-medium">
              {name}
            </Text>
            <Text className="text-xs text-muted-foreground">{meta}</Text>
          </View>
          {onCopy ? (
            <Button variant="outline" size="icon" aria-label={`Copy ${name}`} onPress={onCopy} className="rounded-full">
              <Icon as={Copy} />
            </Button>
          ) : null}
          {onDownload ? (
            <Button
              variant="outline"
              size="icon"
              aria-label={`Download ${name}`}
              onPress={onDownload}
              className="rounded-full"
            >
              <Icon as={Download} />
            </Button>
          ) : null}
        </View>
        <Content content={content} name={name} onRetry={onRetry} />
      </View>
    </Modal>
  );
}

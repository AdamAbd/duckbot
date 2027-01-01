import { Copy, Download, RefreshCw, type LucideIcon } from "lucide-react-native";
import { useEffect, useRef } from "react";
import { Image, Pressable, View } from "react-native";
import { Icon, Text, cn } from "../../lib/rn";
import { Button } from "../ui/button.native";
import { Spinner } from "../ui/spinner.native";
import { pictureFrame, type ChatPictureProps, type ChatPicturesProps } from "./chat-picture.types";

function Action({
  label,
  name,
  icon,
  onAction,
}: {
  label: string;
  name: string;
  icon: LucideIcon;
  onAction: () => void;
}) {
  return (
    <Button variant="ghost" size="icon" aria-label={`${label}: ${name}`} className="size-11" onPress={onAction}>
      <Icon as={icon} />
    </Button>
  );
}

/** One made picture on a phone (Figma 21.07 L58 and L59). */
export function ChatPicture({
  name,
  width,
  height,
  small = false,
  src,
  doing,
  lost,
  note,
  problem,
  onShow,
  onOpen,
  onDownload,
  onCopy,
  onAgain,
  onStop,
}: ChatPictureProps) {
  const show = useRef(onShow);
  show.current = onShow;
  const waits = onShow !== undefined;
  // The list mounts only the messages near the screen.
  useEffect(() => {
    if (waits) show.current?.();
  }, [waits]);
  const box = pictureFrame({ width, height, small }, small ? 175 : 280);
  return (
    <View className={cn("max-w-full gap-1", small ? "w-[175px]" : "w-[280px]")}>
      <View
        style={{ width: box.width, maxWidth: "100%", aspectRatio: box.width / box.height }}
        className={cn("relative overflow-hidden bg-muted", small ? "rounded-xl" : "rounded-2xl")}
      >
        {src ? (
          <Image
            source={{ uri: src }}
            accessibilityLabel={name}
            className={cn("size-full", doing && "opacity-40")}
            resizeMode="contain"
          />
        ) : lost ? (
          <View className="size-full items-center justify-center p-2">
            <Text className="text-center text-muted-foreground">{lost}</Text>
          </View>
        ) : null}
        {onOpen && (src || lost) && !doing ? (
          <Pressable
            accessibilityRole="button"
            aria-label={`Open ${name}`}
            className="absolute inset-0"
            onPress={onOpen}
          />
        ) : null}
        {doing ? (
          <View className="absolute bottom-3 left-3 flex-row items-center gap-2">
            <Spinner />
            <Text role="status">{doing}</Text>
          </View>
        ) : null}
      </View>
      {/* This row has its height from the start, so nothing moves when its buttons come. */}
      <View className="min-h-11 flex-row items-center">
        {onDownload ? <Action label="Download" name={name} icon={Download} onAction={onDownload} /> : null}
        {onCopy ? <Action label="Copy" name={name} icon={Copy} onAction={onCopy} /> : null}
        {onAgain ? <Action label="Make again" name={name} icon={RefreshCw} onAction={onAgain} /> : null}
        {onStop ? (
          <Button variant="ghost" size="action" aria-label={`Stop: ${name}`} onPress={onStop}>
            Stop
          </Button>
        ) : null}
        {note ? <Text className="min-w-0 shrink px-1.5 text-xs text-muted-foreground">{note}</Text> : null}
      </View>
      {problem ? (
        <Text role="alert" className="px-1.5 text-xs text-destructive">
          {problem}
        </Text>
      ) : null}
    </View>
  );
}

export function ChatPictures({ children }: ChatPicturesProps) {
  return <View className="w-full max-w-[358px] flex-row flex-wrap items-start gap-2">{children}</View>;
}

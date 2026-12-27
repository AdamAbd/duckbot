import { Clock3, FileText, RotateCw, X } from "lucide-react-native";
import { useEffect, useRef, type ReactNode } from "react";
import { ActivityIndicator, Image, Pressable, View } from "react-native";
import Svg, { Circle } from "react-native-svg";
import { COLOR, Icon, Text, cn } from "../../lib/rn";
import { Button } from "../ui/button.native";
import { Skeleton } from "../ui/skeleton.native";
import type { AttachmentTileProps, AttachmentTilesProps } from "./attachment-tile.types";
import { attachmentNote, isPictureTile, tileAction, type ChatAttachmentData } from "./model";

const RADIUS = 10;
const LENGTH = 2 * Math.PI * RADIUS;

function StateMark({ state, progress, name }: ChatAttachmentData): ReactNode {
  if (state === "waiting") return <Icon as={Clock3} className="size-5" />;
  if (state === "error") return <Icon as={RotateCw} className="size-5 text-destructive" />;
  if (state !== "uploading") return null;
  if (progress === undefined) return <ActivityIndicator size={20} color={COLOR.mutedForeground} />;
  return (
    <View
      accessibilityRole="progressbar"
      accessibilityLabel={`Uploading ${name}`}
      accessibilityValue={{ min: 0, max: 100, now: progress }}
    >
      <Svg width={24} height={24} viewBox="0 0 24 24" fill="none">
        <Circle cx={12} cy={12} r={RADIUS} stroke={COLOR.border} strokeWidth={2.5} />
        <Circle
          cx={12}
          cy={12}
          r={RADIUS}
          stroke={COLOR.mutedForeground}
          strokeWidth={2.5}
          strokeLinecap="round"
          strokeDasharray={LENGTH}
          strokeDashoffset={LENGTH * (1 - progress / 100)}
          rotation={-90}
          origin="12, 12"
        />
      </Svg>
    </View>
  );
}

/** The narrow mobile tile has space for one or two words. */
function shortNote(attachment: ChatAttachmentData): string | undefined {
  const { state, progress } = attachment;
  if (state === "uploading") return progress === undefined ? "Uploading" : `${progress}%`;
  return state === "error" ? "Try again" : attachmentNote(attachment);
}

export function AttachmentTile({ attachment, onOpen, onRetry, onRemove, onShow, className }: AttachmentTileProps) {
  const show = useRef(onShow);
  show.current = onShow;
  const waits = onShow !== undefined;
  useEffect(() => {
    if (waits) show.current?.();
  }, [waits]);

  const { name, src, state = "idle" } = attachment;
  const picture = isPictureTile(attachment);
  const failed = state === "error";
  const marked = state === "uploading" || state === "waiting" || failed;
  const note = shortNote(attachment);
  const action = tileAction(attachment);
  const press = action === "retry" ? onRetry : action === "open" ? onOpen : undefined;
  return (
    <View
      className={cn(
        "relative size-24 overflow-hidden rounded-surface border",
        failed ? "border-alpha-destructive-30 bg-alpha-destructive-10" : "border-border bg-muted",
        className,
      )}
    >
      {picture ? (
        <>
          {state === "loading" ? (
            <View accessibilityLabel={`Loading ${name}`} className="size-full">
              <Skeleton className="size-full rounded-none" />
            </View>
          ) : (
            <Image source={{ uri: src }} accessibilityLabel={name} className="size-full" resizeMode="cover" />
          )}
          {marked ? (
            <View className="absolute inset-0 items-center justify-center gap-1 bg-background/80">
              <StateMark {...attachment} />
              <Text className={cn("text-xs font-medium", failed && "text-destructive")}>{note}</Text>
            </View>
          ) : null}
        </>
      ) : (
        <View className="size-full justify-between p-2.5">
          {marked ? <StateMark {...attachment} /> : <Icon as={FileText} className="size-5 text-muted-foreground" />}
          <View>
            <Text numberOfLines={1} ellipsizeMode="middle" className="text-xs font-medium">
              {name}
            </Text>
            {note ? (
              <Text
                numberOfLines={1}
                className={cn("text-xs", failed ? "text-destructive" : "text-muted-foreground")}
              >
                {note}
              </Text>
            ) : null}
          </View>
        </View>
      )}
      {press ? (
        <Pressable
          accessibilityRole="button"
          aria-label={failed ? `Try to upload ${name} again` : `Open ${name}`}
          className="absolute inset-0 z-10"
          onPress={press}
        />
      ) : null}
      {onRemove ? (
        <Button
          variant="ghost"
          size="icon-xs"
          aria-label={`Remove ${name}`}
          onPress={onRemove}
          className="absolute top-1.5 right-1.5 z-20 rounded-full bg-background"
        >
          <Icon as={X} size={14} />
        </Button>
      ) : null}
    </View>
  );
}

export function AttachmentTiles({ align = "start", children }: AttachmentTilesProps) {
  return <View className={cn("flex-row flex-wrap gap-2", align === "end" && "justify-end")}>{children}</View>;
}

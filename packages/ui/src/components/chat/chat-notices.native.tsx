import { ArrowDown, FileText, Globe } from "lucide-react-native";
import { Linking, Pressable, View } from "react-native";
import { Icon, Text, cn } from "../../lib/rn";
import { DuckAvatar } from "../brand/duck-avatar.native";
import { Badge } from "../ui/badge.native";
import { Button } from "../ui/button.native";
import { Spinner } from "../ui/spinner.native";
import type {
  ChatDividerProps,
  ConnectionNoticeProps,
  GroupBarProps,
  JumpButtonProps,
  RepliesDividerProps,
  ReplySummaryProps,
  SourcesProps,
  SuggestionChipsProps,
} from "./chat-notices.types";

/** System divider (`Code Bot joined`, `Today`) or the `New since you left` divider. */
export function ChatDivider({ kind = "system", label, className }: ChatDividerProps) {
  const text = label ?? (kind === "new" ? "New since you left" : "");
  return (
    <View role="separator" aria-label={text} className={cn("h-5 w-full flex-row items-center gap-3", className)}>
      <View className="h-px flex-1 bg-border" />
      <Text className={kind === "new" ? "text-foreground" : "text-muted-foreground"}>{text}</Text>
      <View className="h-px flex-1 bg-border" />
    </View>
  );
}

/** Inside a Thread, between the opening post and its replies. Line, label, nothing on the right. */
export function RepliesDivider({ label, className }: RepliesDividerProps) {
  return (
    <View className={cn("h-5 w-full flex-row items-center gap-3", className)}>
      <Text className="text-muted-foreground">{label}</Text>
      <View className="h-px flex-1 bg-border" />
    </View>
  );
}

/** Under a Channel post: who replied, count, last reply time. Opens the Thread. */
export function ReplySummary({ characters, replies, lastReply, onOpen }: ReplySummaryProps) {
  return (
    <Pressable
      role="button"
      onPress={onOpen}
      className="h-5 flex-row items-center gap-2 self-start rounded-control pl-3 active:opacity-70"
    >
      <View className="flex-row">
        {characters.map((c, i) => (
          <DuckAvatar key={`${c}-${i}`} character={c} size={16} className={i > 0 ? "-ml-1" : undefined} />
        ))}
      </View>
      <Text className="font-medium">{replies}</Text>
      <Text className="text-muted-foreground">{lastReply}</Text>
    </Pressable>
  );
}

/** One muted line 8 px above the Composer while offline. The Composer stays usable. */
export function ConnectionNotice({ label = "Connection lost. Reconnecting…", className }: ConnectionNoticeProps) {
  return (
    <View role="status" className={cn("h-5 flex-row items-center justify-center gap-1.5", className)}>
      <Spinner className="size-4" />
      <Text className="text-muted-foreground">{label}</Text>
    </View>
  );
}

/** Floats 16 px above the Composer when the User scrolled up: `New reply` or `Needs you`. */
export function JumpButton({ kind, onJump, className }: JumpButtonProps) {
  return (
    <Button variant="outline" size="sm" onPress={onJump} className={cn("shadow-xs", className)}>
      <Icon as={ArrowDown} />
      {kind === "needs-you" ? "Needs you" : "New reply"}
    </Button>
  );
}

/** Where an answer came from: up to 3 Outline badges, then `+N`. */
export function Sources({ sources, max = 3, onOpen, className }: SourcesProps) {
  const shown = sources.slice(0, max);
  const rest = sources.length - shown.length;
  return (
    <View className={cn("flex-row flex-wrap items-center gap-1.5", className)}>
      {shown.map((source) => (
        <Pressable
          key={source.id}
          role="link"
          onPress={() => (onOpen ? onOpen(source) : source.href ? void Linking.openURL(source.href) : undefined)}
          className="active:opacity-70"
        >
          <Badge variant="outline">
            <Icon as={source.kind === "web" ? Globe : FileText} size={12} />
            {source.label}
          </Badge>
        </Pressable>
      ))}
      {rest > 0 ? <Badge variant="outline">+{rest}</Badge> : null}
    </View>
  );
}

/** Up to three small Outline buttons under the Bot introduction. Never a scroll row. */
export function SuggestionChips({ suggestions, onPick, className }: SuggestionChipsProps) {
  return (
    <View className={cn("flex-row flex-wrap gap-2", className)}>
      {suggestions.slice(0, 3).map((s) => (
        <Button key={s} variant="outline" size="sm" onPress={() => onPick?.(s)}>
          {s}
        </Button>
      ))}
    </View>
  );
}

/** Group conversation header: member ducks, names and round counter. */
export function GroupBar({ characters, members, round, className }: GroupBarProps) {
  return (
    <View className={cn("h-5 w-full flex-row items-center gap-2", className)}>
      <View className="flex-row">
        {characters.map((c, i) => (
          <DuckAvatar key={`${c}-${i}`} character={c} size={20} className={i > 0 ? "-ml-1" : undefined} />
        ))}
      </View>
      <Text numberOfLines={1} className="min-w-0 flex-1 text-muted-foreground">
        {members}
      </Text>
      {round ? <Badge variant="outline">{round}</Badge> : null}
    </View>
  );
}

import { ArrowRight } from "lucide-react-native";
import { View } from "react-native";
import { Icon, Text, cn } from "../../lib/rn";
import { DuckAvatar } from "../brand/duck-avatar.native";
import { ThreadCard } from "../card/thread-card.native";
import { Badge } from "../ui/badge.native";
import type { DeskCardKind, DeskCardProps } from "./desk-card.types";

const DEFAULT_LABELS = {
  "needs-you": ["Skip", "Run now"],
  done: ["Got it", "Open chat"],
  expired: ["Got it", "Open chat"],
  proposal: ["Deny", "Approve"],
  usage: ["Got it", "Change limit"],
} as const satisfies Record<DeskCardKind, readonly [string, string]>;

/** One Desk feed card. Content is plain data; the parent decides what each action does. */
export function DeskCard({
  kind,
  bot,
  character,
  source,
  title,
  body,
  field,
  change,
  secondaryAction,
  primaryAction,
  viewport = "mobile",
  className,
}: DeskCardProps) {
  const [secondaryLabel, primaryLabel] = DEFAULT_LABELS[kind];
  // A proposal shows its field change above the body; without one the body is the plain description (L4).
  const fieldChange = kind === "proposal" && field && change;
  return (
    <ThreadCard
      className={cn(viewport === "mobile" ? "max-w-mobile-content" : "max-w-chat-column", className)}
      meta={
        <View className="mb-2 flex-row items-center gap-2">
          <DuckAvatar character={character} size={16} />
          <Text className="font-medium">{bot}</Text>
          <Text numberOfLines={1} className="min-w-0 flex-1 text-muted-foreground">
            {source}
          </Text>
        </View>
      }
      headerAside={kind === "expired" ? <Badge variant="secondary">Expired</Badge> : undefined}
      title={title}
      description={fieldChange ? undefined : body}
      secondaryAction={{ label: secondaryLabel, ...secondaryAction }}
      primaryAction={{ label: primaryLabel, ...primaryAction }}
    >
      {fieldChange ? (
        <>
          <View className="flex-col gap-1 rounded-surface bg-muted p-3">
            <Text className="text-muted-foreground">{field}</Text>
            <View className="flex-row flex-wrap items-center gap-2">
              <Text>{change.from}</Text>
              <Icon as={ArrowRight} aria-label="to" />
              <Text>{change.to}</Text>
            </View>
          </View>
          {body ? <Text className="text-muted-foreground">{body}</Text> : null}
        </>
      ) : null}
    </ThreadCard>
  );
}

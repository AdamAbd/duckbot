import { Bell } from "lucide-react-native";
import { View } from "react-native";
import { Icon, Text, cn } from "../../lib/rn";
import { BrandMark } from "../brand/brand.native";
import type { ActionProps } from "../../lib/types";
import { DuckAvatar } from "../brand/duck-avatar.native";
import { Button } from "../ui/button.native";
import type { BrowserPermissionPromptProps, NotificationKind, NotificationPreviewProps } from "./notification.types";

const DEFAULT_ACTIONS = {
  "approval-needed": ["Deny", "Approve"],
  "secret-needed": ["Open"],
  "missed-run": ["Skip", "Run now"],
  "run-started": ["Stop"],
} as const satisfies Record<NotificationKind, readonly string[]>;

function Actions({ actions }: { actions: ActionProps[] }) {
  if (actions.length === 0) return null;
  const single = actions.length === 1;
  return (
    <View className="flex-row justify-end gap-2">
      {actions.slice(0, 2).map((a, i) => (
        <Button
          key={a.label}
          variant={i === 0 && !single ? "outline" : a.label === "Stop" ? "outline" : "default"}
          onPress={a.onAction}
          disabled={a.disabled}
          loading={a.loading}
          loadingLabel={a.loadingLabel}
        >
          {a.label}
        </Button>
      ))}
    </View>
  );
}

/** Preview of a push or desktop notification (Settings, onboarding). Real pushes come from FCM. */
export function NotificationPreview({
  surface,
  kind,
  bot,
  character,
  body,
  time = "now",
  actions,
  className,
}: NotificationPreviewProps) {
  const resolved =
    surface === "desktop-native" || (kind === "run-started" && surface !== "desktop-native-phase-2")
      ? []
      : (actions ?? DEFAULT_ACTIONS[kind].map((label) => ({ label })));
  const frame = cn(
    "w-full max-w-mobile-content flex-col gap-3 rounded-surface border border-border bg-card p-4 shadow-lg",
    className,
  );
  if (surface === "mobile-push") {
    return (
      <View className={frame}>
        <View className="flex-row items-center gap-2">
          <DuckAvatar character={character} size={16} />
          <Text className="flex-1 text-muted-foreground">Duck Bot</Text>
          <Text className="text-muted-foreground">{time}</Text>
        </View>
        <View className="flex-col gap-0.5">
          <Text className="font-medium">{bot}</Text>
          <Text>{body}</Text>
        </View>
        <Actions actions={resolved} />
      </View>
    );
  }
  return (
    <View className={frame}>
      <View className="flex-row items-start gap-3">
        <BrandMark size={32} />
        <View className="min-w-0 flex-1 flex-col gap-0.5">
          <View className="flex-row items-center gap-2">
            <Text numberOfLines={1} className="flex-1 font-medium">
              {bot}
            </Text>
            <Text className="text-muted-foreground">{time}</Text>
          </View>
          {surface === "web-push" ? <Text className="text-muted-foreground">Chrome · duckbot.app</Text> : null}
          <Text>{body}</Text>
        </View>
      </View>
      <Actions actions={resolved} />
    </View>
  );
}

/** Mobile: the system asks (M10); this preview card keeps the same copy for the gallery and onboarding. */
export function BrowserPermissionPrompt({
  origin = "duckbot.app",
  onBlock,
  onAllow,
  className,
}: BrowserPermissionPromptProps) {
  return (
    <View
      className={cn("w-popover flex-col gap-3 rounded-surface border border-border bg-card p-4 shadow-lg", className)}
    >
      <Text className="text-muted-foreground">{origin} wants to</Text>
      <View className="flex-row items-center gap-2">
        <Icon as={Bell} />
        <Text>Show notifications</Text>
      </View>
      <View className="flex-row justify-end gap-2">
        <Button variant="outline" onPress={onBlock}>
          Block
        </Button>
        <Button onPress={onAllow}>Allow</Button>
      </View>
    </View>
  );
}

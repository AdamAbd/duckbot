import {
  Bell,
  BookOpen,
  BrainCircuit,
  ChevronLeft,
  ChevronRight,
  Gauge,
  KeyRound,
  Link2,
  LogOut,
  Monitor,
  User,
  X,
} from "lucide-react-native";
import * as React from "react";
import { Modal, Pressable, ScrollView, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Icon, Text, cn } from "../../lib/rn";
import { Button } from "../ui/button.native";
import { SETTINGS_TABS, type SettingsModalProps, type SettingsTab } from "./settings-modal.types";

const ICONS = {
  account: User,
  models: BrainCircuit,
  apps: Link2,
  skills: BookOpen,
  vault: KeyRound,
  computers: Monitor,
  usage: Gauge,
} as const satisfies Record<SettingsTab, typeof User>;

function Row({
  icon,
  label,
  onPress,
  chevron = true,
  first,
}: {
  icon: typeof User;
  label: string;
  onPress?: () => void;
  chevron?: boolean;
  first: boolean;
}) {
  return (
    <Pressable
      role="button"
      onPress={onPress}
      className={cn("h-[51px] flex-row items-center gap-3 px-4 active:bg-muted", !first && "border-t border-border")}
    >
      <Icon as={icon} />
      <Text className="flex-1">{label}</Text>
      {chevron ? <Icon as={ChevronRight} /> : null}
    </Pressable>
  );
}

/**
 * Mobile Settings Sheet (Figma M1–M9): a bottom sheet with a grabber. It opens on the list
 * (two cards); a row opens that page with a back arrow. Same props as the desktop modal.
 */
export function SettingsModal({
  open,
  onOpenChange,
  tab,
  onTabChange,
  title,
  description,
  onBack,
  action,
  actionVariant,
  children,
  showIndex,
  onNotifications,
  onLogOut,
}: SettingsModalProps) {
  const insets = useSafeAreaInsets();
  // A link to a page other than the default Account (`?settings=computers`) opens that page.
  const [localPage, setPage] = React.useState(tab !== "account");
  React.useEffect(() => {
    if (!open) setPage(false);
  }, [open]);
  const page = showIndex === undefined ? localPage : !showIndex;
  const current = SETTINGS_TABS.find((t) => t.value === tab) ?? { label: "Settings", description: "" };
  const close = () => onOpenChange(false);
  const back = onBack ?? (() => setPage(false));
  return (
    <Modal
      visible={open}
      transparent
      animationType="slide"
      statusBarTranslucent
      navigationBarTranslucent
      onRequestClose={() => (page ? back() : close())}
    >
      <View className="flex-1 justify-end bg-alpha-black-10">
        <Pressable aria-label="Close" className="absolute inset-0" onPress={close} />
        <View className="h-[93%] w-full rounded-t-[24px] bg-background" style={{ paddingBottom: insets.bottom }}>
          <View className="items-center pt-2">
            <View className="h-1 w-9 rounded-full bg-border" />
          </View>
          <View className="h-14 flex-row items-center gap-2 px-4">
            {page ? (
              <Button variant="ghost" size="icon-sm" aria-label="Back" onPress={back} className="-ml-1">
                <Icon as={ChevronLeft} />
              </Button>
            ) : null}
            <Text role="heading" numberOfLines={1} className="min-w-0 flex-1 font-semibold">
              {page ? (title ?? current.label) : "Settings"}
            </Text>
            {page && action ? (
              <Button
                variant={actionVariant ?? "outline"}
                size="sm"
                onPress={action.onAction}
                disabled={action.disabled}
                loading={action.loading}
                loadingLabel={action.loadingLabel}
              >
                {action.label}
              </Button>
            ) : null}
            <Button variant="ghost" size="icon-sm" aria-label="Close" onPress={close} className="-mr-1">
              <Icon as={X} />
            </Button>
          </View>
          <ScrollView
            key={page ? (title ?? tab) : "index"}
            className="min-h-0 flex-1"
            contentContainerClassName="flex-col gap-6 px-4 pt-2 pb-6"
            keyboardShouldPersistTaps="handled"
          >
            {page ? (
              <>
                {description ? <Text className="text-muted-foreground">{description}</Text> : null}
                {children}
              </>
            ) : (
              <>
                <View className="overflow-hidden rounded-surface border border-border bg-card">
                  {SETTINGS_TABS.map((t, i) => (
                    <Row
                      key={t.value}
                      first={i === 0}
                      icon={ICONS[t.value]}
                      label={t.label}
                      onPress={() => {
                        onTabChange(t.value);
                        setPage(true);
                      }}
                    />
                  ))}
                </View>
                <View className="overflow-hidden rounded-surface border border-border bg-card">
                  <Row
                    first
                    icon={Bell}
                    label="Notifications"
                    onPress={() => {
                      onNotifications?.();
                      setPage(true);
                    }}
                  />
                  <Row first={false} icon={LogOut} label="Log out" chevron={false} onPress={onLogOut} />
                </View>
              </>
            )}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

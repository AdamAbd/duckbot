import {
  Bell,
  BookOpen,
  BrainCircuit,
  ChevronLeft,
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
import { Icon, Text } from "../../lib/rn";
import { ListCard, ListRow } from "../list/list.native";
import { Button } from "../ui/button.native";
import { Toaster } from "../ui/sonner.native";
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
                <ListCard>
                  {SETTINGS_TABS.map((t) => (
                    <ListRow
                      key={t.value}
                      media={<Icon as={ICONS[t.value]} />}
                      title={t.label}
                      chevron
                      onSelect={() => {
                        onTabChange(t.value);
                        setPage(true);
                      }}
                    />
                  ))}
                </ListCard>
                <ListCard>
                  <ListRow
                    media={<Icon as={Bell} />}
                    title="Notifications"
                    chevron
                    onSelect={() => {
                      onNotifications?.();
                      setPage(true);
                    }}
                  />
                  <ListRow media={<Icon as={LogOut} />} title="Log out" onSelect={() => onLogOut?.()} />
                </ListCard>
              </>
            )}
          </ScrollView>
        </View>
      </View>
      {/* The Toaster of the app is behind this window. */}
      <Toaster position="bottom" />
    </Modal>
  );
}

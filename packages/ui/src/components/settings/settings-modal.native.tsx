import { ChevronLeft, LogOut, X } from "lucide-react-native";
import * as React from "react";
import { KeyboardAvoidingView, Modal, ScrollView, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Icon, Text } from "../../lib/rn";
import { ListCard, ListRow, SectionHeader } from "../list/list.native";
import { ActionBar } from "../page/action-bar.native";
import { Button } from "../ui/button.native";
import { Toaster } from "../ui/sonner.native";
import { currentTab, type SettingsModalProps } from "./settings-modal.types";

/** Close and Back are in the same position. */
const ROUND = "size-11 rounded-full";

/**
 * Mobile Settings (Figma M1–M9), full screen. It opens on the list with the two groups and `Log out`.
 * A row opens its page. Android Back does the same as Back. Same props as the desktop modal.
 */
export function SettingsModal({
  open,
  onOpenChange,
  groups,
  tab,
  onTabChange,
  title,
  description,
  pageKey = tab,
  onBack,
  action,
  actionVariant,
  children,
  bottomBar,
  fill = false,
  showIndex,
  onShowIndex,
  onLogOut,
}: SettingsModalProps) {
  const insets = useSafeAreaInsets();
  // A link to a page other than the default Account (`?settings=computers`) opens that page.
  const [localPage, setPage] = React.useState(tab !== "account");
  React.useEffect(() => {
    if (!open) setPage(false);
  }, [open]);
  const page = showIndex === undefined ? localPage : !showIndex;
  const bar = page ? bottomBar : undefined;
  const close = () => onOpenChange(false);
  const back = onBack ?? onShowIndex ?? (() => setPage(false));
  return (
    <Modal
      visible={open}
      animationType="slide"
      statusBarTranslucent
      navigationBarTranslucent
      onRequestClose={() => (page ? back() : close())}
    >
      {/* Edge to edge: nothing resizes for the keyboard, which would cover the bar. */}
      <KeyboardAvoidingView
        behavior="padding"
        enabled={Boolean(bar)}
        className="flex-1 bg-background"
        style={{ paddingTop: insets.top }}
      >
        <View className="flex-row items-center gap-2 px-4 py-2">
          <Button
            variant="outline"
            size="icon"
            aria-label={page ? "Back" : "Close"}
            onPress={page ? back : close}
            className={ROUND}
          >
            <Icon as={page ? ChevronLeft : X} />
          </Button>
          <Text role="heading" numberOfLines={1} className="min-w-0 flex-1 text-center font-semibold">
            {page ? (title ?? currentTab(groups, tab)?.label ?? "Settings") : "Settings"}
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
              {action.media}
              {action.label}
            </Button>
          ) : (
            <View className="size-11" />
          )}
        </View>
        {page && fill ? (
          <View key={pageKey} className="min-h-0 flex-1">
            {children}
          </View>
        ) : (
          <ScrollView
            key={page ? pageKey : "index"}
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
                {groups.map((group) => (
                  <View key={group.label} className="flex-col gap-2">
                    <SectionHeader title={group.label} />
                    <ListCard>
                      {group.tabs.map((t) => (
                        <ListRow
                          key={t.value}
                          media={t.icon}
                          title={t.label}
                          value={t.attention ?? t.status}
                          valueTone={t.attention ? "warning" : "muted"}
                          chevron
                          onSelect={() => {
                            onTabChange(t.value);
                            setPage(true);
                          }}
                        />
                      ))}
                    </ListCard>
                  </View>
                ))}
                {onLogOut ? (
                  <ListCard>
                    <ListRow media={<Icon as={LogOut} />} title="Log out" onSelect={onLogOut} />
                  </ListCard>
                ) : null}
              </>
            )}
          </ScrollView>
        )}
        {/* The bar keeps clear of the system bar itself. */}
        {bar ? <ActionBar>{bar}</ActionBar> : <View style={{ height: insets.bottom }} />}
      </KeyboardAvoidingView>
      {/* The Toaster of the app is behind this window. */}
      <Toaster position="bottom" />
    </Modal>
  );
}

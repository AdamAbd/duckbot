import { ChevronLeft, LogOut, Search, X } from "lucide-react-native";
import * as React from "react";
import { KeyboardAvoidingView, Modal, Pressable, ScrollView, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Icon, Text } from "../../lib/rn";
import { ListCard, ListRow, SectionHeader } from "../list/list.native";
import { ActionBar } from "../page/action-bar.native";
import { InlineEmpty } from "../page/inline-empty.native";
import { Button } from "../ui/button.native";
import { InputGroup, InputGroupAddon, InputGroupInput } from "../ui/input-group.native";
import { Toaster } from "../ui/sonner.native";
import { currentTab, SETTINGS_SEARCH, type SettingsModalProps, type SettingsModalSearch } from "./settings-modal.types";

function Results({ search, onSelect }: { search: SettingsModalSearch; onSelect: (id: string) => void }) {
  if (!search.query.trim()) return <Text className="text-center text-muted-foreground">{SETTINGS_SEARCH.hint}</Text>;
  if (search.results.length === 0) return <InlineEmpty {...SETTINGS_SEARCH.empty} />;
  return (
    <ListCard>
      {search.results.map((r) => (
        <ListRow
          key={r.id}
          media={r.icon}
          title={r.label}
          description={r.tab}
          chevron
          onSelect={() => onSelect(r.id)}
        />
      ))}
    </ListCard>
  );
}

function SearchField({ search }: { search: SettingsModalSearch }) {
  return (
    <InputGroup className="h-11 flex-1 rounded-full bg-track">
      <InputGroupAddon>
        <Icon as={Search} />
      </InputGroupAddon>
      <InputGroupInput
        autoFocus
        autoCorrect="off"
        returnKeyType="search"
        aria-label={SETTINGS_SEARCH.label}
        placeholder={SETTINGS_SEARCH.label}
        value={search.query}
        onChange={(e: { target: { value: string } }) => search.onQueryChange(e.target.value)}
      />
    </InputGroup>
  );
}

/**
 * Mobile Settings (Figma M1–M9), full screen. It opens on the list with the two groups and `Log out`.
 * A row opens its page. Android Back does the same as Back. Same props as the desktop modal.
 */
export function SettingsModal({
  open,
  onOpenChange,
  groups,
  search,
  tab,
  onTabChange,
  title,
  fill = false,
  narrowTitle = ["account", "general", "vault"].includes(tab) || (tab === "apps" && fill) ? "below" : undefined,
  description,
  pageKey = tab,
  onBack,
  action,
  headerMenu,
  actionVariant,
  children,
  bottomBar,
  showIndex,
  onShowIndex,
  onLogOut,
}: SettingsModalProps) {
  const insets = useSafeAreaInsets();
  const lead = tab === "apps" && narrowTitle === "below" && !!description;
  // A link to a page other than the default Account (`?settings=computers`) opens that page.
  const [localPage, setPage] = React.useState(tab !== "account");
  // Otherwise an initial picker can open behind the Android Settings window.
  const [shown, setShown] = React.useState(false);
  React.useEffect(() => {
    if (!open) {
      setPage(false);
      setShown(false);
    }
  }, [open]);
  const page = showIndex === undefined ? localPage : !showIndex;
  // The search page (Figma M15 and M16) is above the list.
  const [searching, setSearching] = React.useState(false);
  const searchPage = !page && searching ? search : undefined;
  const leaveSearch = () => {
    setSearching(false);
    search?.onQueryChange("");
  };
  const bar = page ? (
    bottomBar
  ) : searchPage ? (
    <SearchField search={searchPage} />
  ) : search ? (
    <Pressable
      role="button"
      aria-label={SETTINGS_SEARCH.label}
      onPress={() => setSearching(true)}
      className="h-11 flex-1 flex-row items-center gap-2 rounded-full bg-track px-2.5"
    >
      <Icon as={Search} />
      <Text className="text-muted-foreground">{SETTINGS_SEARCH.label}</Text>
    </Pressable>
  ) : undefined;
  const close = () => onOpenChange(false);
  const back = searchPage ? leaveSearch : (onBack ?? onShowIndex ?? (() => setPage(false)));
  const hasBack = page || Boolean(searchPage);
  return (
    <Modal
      visible={open}
      onShow={() => setShown(true)}
      animationType="slide"
      statusBarTranslucent
      navigationBarTranslucent
      onRequestClose={() => (hasBack ? back() : close())}
    >
      {/* Edge to edge: nothing resizes for the keyboard, which would cover the bar. */}
      <KeyboardAvoidingView
        behavior="padding"
        enabled={Boolean(bar) || (page && fill)}
        className="flex-1 bg-background"
        style={{ paddingTop: insets.top }}
      >
        <View className="flex-row items-center gap-2 px-4 py-1.5">
          <Button
            variant="outline"
            size="icon"
            roundIcon
            aria-label={hasBack ? "Back" : "Close"}
            onPress={hasBack ? back : close}
          >
            <Icon as={hasBack ? ChevronLeft : X} className="size-5" />
          </Button>
          {page && narrowTitle ? (
            <View className="flex-1" />
          ) : (
            <Text role="heading" numberOfLines={1} className="min-w-0 flex-1 text-center text-base font-semibold">
              {page ? (title ?? currentTab(groups, tab)?.label ?? "Settings") : searchPage ? "Search" : "Settings"}
            </Text>
          )}
          {page && headerMenu ? (
            headerMenu
          ) : page && action ? (
            <Button
              variant={actionVariant === "icon" ? "outline" : (actionVariant ?? "outline")}
              size={actionVariant === "icon" ? "icon" : "sm"}
              className={
                (tab === "bots" || (fill && (tab === "apps" || tab === "skills"))) && actionVariant !== "icon"
                  ? "h-11 rounded-full px-3.5"
                  : undefined
              }
              roundIcon={actionVariant === "icon"}
              {...(actionVariant === "icon" ? { "aria-label": action.label } : {})}
              onPress={action.onAction}
              disabled={action.disabled}
              loading={action.loading}
              loadingLabel={action.loadingLabel}
            >
              {action.media}
              {actionVariant === "icon" ? null : action.label}
            </Button>
          ) : (
            <View className="size-11" />
          )}
        </View>
        {page && narrowTitle === "below" ? (
          <Text
            role="heading"
            className={lead ? "px-4 pt-2 text-2xl font-semibold" : "px-4 pt-2 pb-4 text-2xl font-semibold"}
          >
            {title ?? currentTab(groups, tab)?.label}
          </Text>
        ) : null}
        {page && fill ? (
          <View key={pageKey} className="min-h-0 flex-1">
            {children}
          </View>
        ) : (
          <ScrollView
            key={page ? pageKey : searchPage ? "search" : "index"}
            className="min-h-0 flex-1"
            contentContainerClassName={lead ? "flex-col gap-6 px-4 pt-1 pb-6" : "flex-col gap-6 px-4 pt-2 pb-6"}
            keyboardShouldPersistTaps="handled"
          >
            {page ? (
              <>
                {description ? <Text className="text-muted-foreground">{description}</Text> : null}
                {tab === "models" && !shown ? null : children}
              </>
            ) : searchPage ? (
              <Results
                search={searchPage}
                onSelect={(id) => {
                  searchPage.onSelect(id);
                  setPage(true);
                  leaveSearch();
                }}
              />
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

import { Gauge } from "lucide-react";
import { useMe, usePlatform } from "@duckbot/data";
import { Button, Icon, useIsMobile, SettingsModal, type SettingsModalGroup } from "@duckbot/ui";
import { useCallback, useMemo, useState } from "react";
import { HeaderActionContext, type PageHeaderAction } from "./header";
import { DataDownloadWatch } from "./data-download";
import { useOverlayNavigation } from "./navigation";
import { searchSettings } from "./settings-search";
import {
  closedSettingsParams,
  isSettingsOpen,
  resolveSettings,
  settingsParamNames,
  settingsParams,
  settingsTabs,
  type SettingsView,
} from "./settings-route";
import {
  SETTINGS_GROUPS,
  type OpenSettingsOptions,
  type SettingsParams,
  type SettingsTab,
  type SettingsText,
} from "./settings-tab";
import { UnsavedPlace, useLogOut } from "./unsaved";

export interface SettingsHostProps {
  /** Called after Log out. Default: go to `/sign-in`. */
  onSignedOut?: () => void;
}

/** The list for `SettingsModal`. The tabs of one Surface never change, so the order of the hooks is fixed. */
function useGroups(tabs: readonly SettingsTab[]): SettingsModalGroup[] {
  const rows = tabs.map((tab) => {
    // oxlint-disable-next-line react/rules-of-hooks -- see above
    const status = tab.useStatus?.();
    return {
      group: tab.group,
      value: tab.id,
      label: tab.label,
      description: tab.description,
      icon: <Icon as={tab.icon} />,
      status: status?.value,
      attention: status?.attention,
    };
  });
  return SETTINGS_GROUPS.map((label) => ({ label, tabs: rows.filter((row) => row.group === label) }));
}

function text(value: SettingsText | undefined, params: SettingsParams) {
  if (value === undefined || typeof value === "string") return value;
  const Text = value;
  return <Text params={params} />;
}

/**
 * Global Settings Modal. Self-contained: it reads `?settings=<tab>` and the params of the detail
 * pages from the current route (routes.md) and renders nothing when closed. Mount it once in the app
 * shell. `tabs.tsx` has the tabs and their pages.
 */
export function SettingsHost({ onSignedOut }: SettingsHostProps) {
  const nav = useOverlayNavigation();
  const mobile = usePlatform().kind === "mobile";
  const tabs = settingsTabs(mobile);
  return (
    <>
      <DataDownloadWatch />
      {isSettingsOpen(nav.search) ? (
        <OpenSettings tabs={tabs} view={resolveSettings(nav.search, nav.hash, tabs)} onSignedOut={onSignedOut} />
      ) : null}
    </>
  );
}

function OpenSettings({
  tabs,
  view: { tab, page, params },
  onSignedOut,
}: SettingsHostProps & { tabs: readonly SettingsTab[]; view: SettingsView }) {
  const nav = useOverlayNavigation();
  const [action, setAction] = useState<PageHeaderAction | null>(null);
  const groups = useGroups(tabs);
  const me = useMe();
  const narrow = useIsMobile();
  const platform = usePlatform().kind;
  if (
    platform !== "mobile" &&
    narrow &&
    nav.search.get("settings") === "" &&
    me.data?.canAdmin &&
    !me.error &&
    groups[0]
  ) {
    groups[0] = {
      ...groups[0],
      tabs: [...groups[0].tabs, { value: "admin", label: "Admin", icon: <Icon as={Gauge} /> }],
    };
  }
  // Not in the address, and gone when Settings closes.
  const [query, setQuery] = useState("");
  const [picked, setPicked] = useState<string | null>(null);
  const found = searchSettings(tabs, query, platform);

  const open = useCallback(
    (next: SettingsParams, options: OpenSettingsOptions = {}) =>
      nav.setParams(settingsParams(options.tab ?? tab.id, next, nav.search), {
        replace: options.replace ?? false,
        hash: null,
      }),
    [nav, tab.id],
  );
  const signedOut = useCallback(() => {
    if (onSignedOut) onSignedOut();
    else nav.navigate("/sign-in");
  }, [nav, onSignedOut]);
  const { logOut, question } = useLogOut(signedOut);
  const place = useMemo(settingsParamNames, []);
  const detailTitle =
    tab.id === "models" &&
    ((platform !== "desktop" && page.when?.["agent"]) || (platform !== "web" && page.when?.["provider"]));
  const mcpPage =
    (platform === "mobile" || platform === "web") &&
    tab.id === "apps" &&
    (page.when?.["mcp"] || page.when?.["add"] === "mcp");
  const appDetail = (platform === "mobile" || platform === "web") && tab.id === "apps" && page.when?.["app"];
  const largeTitle =
    platform === "web" && (tab.id === "account" || tab.id === "general" || tab.id === "apps" || tab.id === "vault");
  const bottomAction =
    (platform === "mobile" || (narrow && platform === "web")) && action?.narrowBottom ? action : null;

  return (
    <HeaderActionContext.Provider value={setAction}>
      <SettingsModal
        open
        onOpenChange={(o) => (o ? undefined : nav.setParams(closedSettingsParams(nav.search), { hash: null }))}
        groups={groups}
        search={{
          query,
          onQueryChange: (next) => {
            setQuery(next);
            setPicked(null);
          },
          results: found.map((f) => ({
            id: f.id,
            label: f.setting.label,
            tab: f.tab.label,
            icon: <Icon as={f.tab.icon} />,
            active: f.id === picked && f.tab === tab,
          })),
          onSelect: (id) => {
            const result = found.find((f) => f.id === id);
            if (!result) return;
            setPicked(id);
            open(result.setting.params ?? {}, { tab: result.tab.id });
          },
        }}
        tab={tab.id}
        onTabChange={(id) => (id === "admin" ? nav.navigate("/admin") : open({}, { tab: id }))}
        title={
          (platform === "mobile" || platform === "web") &&
          tab.id === "apps" &&
          page.fill &&
          page.when?.["show"] === "connected"
            ? "Connected apps"
            : text(page.title, params)
        }
        narrowTitle={
          mcpPage
            ? "below"
            : detailTitle || appDetail
              ? "content"
              : (page.narrowTitle ?? (largeTitle ? "below" : undefined))
        }
        description={detailTitle ? undefined : text(page.description, params)}
        pageKey={`${tab.id}/${tab.pages.indexOf(page)}`}
        onBack={
          page === tab.pages[0]
            ? undefined
            : () => open((typeof page.back === "function" ? page.back(params) : page.back) ?? {})
        }
        headerMenu={bottomAction?.headerMenu}
        action={bottomAction ? undefined : (action ?? undefined)}
        actionVariant={platform === "web" && tab.id === "usage" ? "icon" : action?.variant}
        bottomBar={
          bottomAction ? (
            <Button
              size="action"
              className="w-full"
              aria-label={bottomAction.accessibleName}
              disabled={bottomAction.disabled}
              loading={bottomAction.loading}
              loadingLabel={bottomAction.loadingLabel}
              onClick={bottomAction.onAction}
            >
              {bottomAction.label}
            </Button>
          ) : page.BottomBar ? (
            <page.BottomBar params={params} open={open} />
          ) : undefined
        }
        fill={page.fill}
        showIndex={nav.search.get("settings") === ""}
        onShowIndex={() => open({}, { tab: "" })}
        onLogOut={logOut}
      >
        <UnsavedPlace value={place}>
          <page.Page params={params} open={open} onSignedOut={signedOut} />
        </UnsavedPlace>
        {question}
      </SettingsModal>
    </HeaderActionContext.Provider>
  );
}

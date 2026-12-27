import type { SkillReview } from "@duckbot/domain";
import { SettingsModal, toast, type SettingsTab } from "@duckbot/ui";
import { useQueryClient } from "@tanstack/react-query";
import { useMcpServers, usePlatform, useSignOut, useVendors } from "@duckbot/data";
import { useCallback, useState } from "react";
import { vendorLabel } from "./catalog";
import { HeaderActionContext, type PageHeaderAction } from "./header";
import { useOverlayNavigation } from "./navigation";
import { AccountPage, NotificationsSection } from "./pages/account";
import { AddProviderPage } from "./pages/add-provider";
import { AppsPage } from "./pages/apps";
import { ComputersPage } from "./pages/computers";
import { AddMcpPage, McpReviewPage } from "./pages/mcp";
import { ModelsPage } from "./pages/models";
import { ProviderPage } from "./pages/provider";
import { AddSkillPage, SkillReviewPage, SkillsPage, skillReviewKey } from "./pages/skills";
import { UsagePage } from "./pages/usage";
import { VaultPage } from "./pages/vault";
import {
  closedSettingsParams,
  isSettingsOpen,
  resolveSettingsView,
  settingsParams,
  type SettingsView,
} from "./settings-route";

export interface SettingsHostProps {
  /** Called after Log out. Default: go to `/sign-in`. */
  onSignedOut?: () => void;
}

interface Heading {
  title?: string;
  description?: string;
  back?: SettingsView;
}

function useHeading(view: SettingsView): Heading {
  const qc = useQueryClient();
  const vendors = useVendors();
  const mcp = useMcpServers();
  const platform = usePlatform();
  switch (view.page) {
    case "provider": {
      const label =
        vendors.data?.find((v) => v.vendor === view.provider)?.label ??
        vendorLabel(view.provider as never) ??
        "Provider";
      return {
        title: label,
        description:
          view.provider === "openrouter"
            ? "Turn on only the models you want to see in pickers."
            : "Turn off models you don't use. They leave every model picker.",
        back: { page: "models" },
      };
    }
    case "add-provider":
      return {
        title: "Add provider",
        description: "Your key is saved to the Vault. Bots never see it.",
        back: { page: "models" },
      };
    case "add-mcp":
      return {
        title: "Add custom MCP",
        description: "Connect any HTTPS MCP server. Bots use it after you review its tools.",
        back: { page: "apps", q: "" },
      };
    case "mcp":
      return {
        title: mcp.data?.find((s) => s.id === view.id)?.name ?? "MCP server",
        description: "Choose what each tool may do before Bots use it.",
        back: { page: "apps", q: "" },
      };
    case "add-skill":
      return {
        title: "Add a skill",
        description: "You pick which Bots use it after it installs.",
        back: { page: "skills" },
      };
    case "computers":
      return view.pair
        ? {
            title: "Pair a Desktop",
            description:
              platform.kind === "desktop"
                ? "Connect this Desktop to your account."
                : "Enter the 8-character code shown in the Duck Bot Desktop app.",
            back: { page: "computers", pair: false },
          }
        : {};
    case "skill-review":
      return {
        title: qc.getQueryData<SkillReview>(skillReviewKey(view.skill))?.name ?? "Review",
        description: "Check what it reads, changes and runs before you install it.",
        back: { page: "add-skill" },
      };
    default:
      return {};
  }
}

function tabView(tab: SettingsTab): SettingsView {
  if (tab === "apps") return { page: "apps", q: "" };
  if (tab === "computers") return { page: "computers", pair: false };
  return { page: tab };
}

function SettingsBody({
  view,
  go,
  onSignedOut,
}: {
  view: SettingsView;
  go: (v: SettingsView, replace?: boolean) => void;
  onSignedOut: () => void;
}) {
  switch (view.page) {
    case "account":
      return <AccountPage section={view.section} onSignedOut={onSignedOut} />;
    case "models":
      return (
        <ModelsPage
          onOpenProvider={(provider) => go({ page: "provider", provider })}
          onAddProvider={() => go({ page: "add-provider" })}
          onOpenComputers={() => go({ page: "computers", pair: false })}
        />
      );
    case "provider":
      return <ProviderPage vendor={view.provider} onRemoved={() => go({ page: "models" }, true)} />;
    case "add-provider":
      return <AddProviderPage />;
    case "apps":
      return (
        <AppsPage
          q={view.q}
          onQueryChange={(q) => go({ page: "apps", q }, true)}
          onAddCustom={() => go({ page: "add-mcp" })}
          onOpenMcp={(id) => go({ page: "mcp", id })}
        />
      );
    case "add-mcp":
      return <AddMcpPage onAdded={(id) => go({ page: "mcp", id }, true)} />;
    case "mcp":
      return <McpReviewPage id={view.id} onDone={() => go({ page: "apps", q: "" })} />;
    case "skills":
      return (
        <SkillsPage onAdd={() => go({ page: "add-skill" })} onReview={(skill) => go({ page: "skill-review", skill })} />
      );
    case "add-skill":
      return <AddSkillPage onReview={(skill) => go({ page: "skill-review", skill })} />;
    case "skill-review":
      return (
        <SkillReviewPage
          slug={view.skill}
          onRestart={() => go({ page: "add-skill" }, true)}
          onInstalled={() => go({ page: "skills" }, true)}
        />
      );
    case "vault":
      return <VaultPage />;
    case "computers":
      return (
        <ComputersPage
          pair={view.pair}
          onPair={() => go({ page: "computers", pair: true })}
          onPaired={() => go({ page: "computers", pair: false }, true)}
          addCloud={view.add === "cloud"}
          onAddCloud={(open) => go({ page: "computers", pair: false, ...(open ? { add: "cloud" } : {}) }, !open)}
        />
      );
    case "usage":
      return <UsagePage />;
  }
}

/**
 * Global Settings Modal (lanes G and H). Self-contained: it reads `?settings=<tab>` and the
 * drill-in params from the current route (routes.md) and renders nothing when closed. Mount it
 * once in the app shell. The Base UI Dialog handles Esc, the focus trap, and focus return.
 */
export function SettingsHost({ onSignedOut }: SettingsHostProps) {
  const nav = useOverlayNavigation();
  const [action, setAction] = useState<PageHeaderAction | null>(null);
  const mobile = usePlatform().kind === "mobile";
  const signOut = useSignOut();
  const open = isSettingsOpen(nav.search);
  const { tab, view } = resolveSettingsView(nav.search, nav.hash);
  const heading = useHeading(view);
  const notifications = mobile && view.page === "account" && view.section === "notifications";

  const go = useCallback(
    (next: SettingsView, replace = false) =>
      nav.setParams(settingsParams(next), {
        replace,
        hash: next.page === "account" && next.section ? "notifications" : null,
      }),
    [nav],
  );
  const close = useCallback(() => nav.setParams(closedSettingsParams(), { hash: null }), [nav]);
  const signedOut = useCallback(() => {
    if (onSignedOut) onSignedOut();
    else nav.navigate("/sign-in");
  }, [nav, onSignedOut]);

  if (!open) return null;
  return (
    <HeaderActionContext.Provider value={setAction}>
      <SettingsModal
        open
        onOpenChange={(o) => (o ? undefined : close())}
        tab={tab}
        onTabChange={(t: SettingsTab) => go(tabView(t))}
        showIndex={mobile && nav.search.get("settings") === ""}
        title={notifications ? "Notifications" : heading.title}
        description={heading.description}
        onBack={
          heading.back
            ? () => go(heading.back!)
            : mobile
              ? () => nav.setParams({ ...closedSettingsParams(), settings: "" }, { hash: null })
              : undefined
        }
        action={action ?? undefined}
        actionVariant={action?.variant}
        onNotifications={() => nav.setParams({ ...closedSettingsParams(), settings: "notifications" }, { hash: null })}
        onLogOut={() => {
          if (!signOut.isPending)
            signOut.mutate(undefined, {
              onSuccess: signedOut,
              onError: () => toast.error("Could not log out. Try again."),
            });
        }}
      >
        {notifications ? (
          <NotificationsSection standalone focus={false} />
        ) : (
          <SettingsBody view={view} go={go} onSignedOut={signedOut} />
        )}
      </SettingsModal>
    </HeaderActionContext.Provider>
  );
}

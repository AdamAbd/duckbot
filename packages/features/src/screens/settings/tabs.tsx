import { queryKeys, useApps, useMcpServers, usePlatform, useVendors } from "@duckbot/data";
import {
  appAccounts,
  appAccountLabel,
  appsOfUser,
  isAdvancedSlot,
  notificationChoice,
  type ModelSlots,
  type NotificationSettings,
  type UsageView,
  type ComputersView,
  type SecretMetadata,
  type Skill,
  UNPROVEN_SLOTS,
} from "@duckbot/domain";
import {
  Bell,
  Blocks,
  Bot,
  BookOpen,
  Brain,
  Gauge,
  KeyRound,
  Mail,
  Monitor,
  SlidersHorizontal,
  UserRound,
} from "lucide-react";
import { NOTIFICATION_OPTIONS, useIsMobile } from "@duckbot/ui";
import { parseSkillLink } from "./skill-link";
import { PairDesktop } from "../computer";
import { useRemainingLimit } from "./pages/usage-limits";
import { modelLabel, providerProblem } from "./catalog";
import { AccountPage } from "./pages/account";
import { AddProviderPage } from "./pages/add-provider";
import { AgentsPage } from "./pages/agents";
import { AppDetailsPage } from "./pages/app";
import { AppsPage, ConnectedAppsPage } from "./pages/apps";
import { SharedBotPreview } from "../bots/shared";
import { ReadyBotsPage } from "./pages/ready-bots";
import { ReadyDetailsPage } from "./pages/ready-details";
import { BotsBar, YourBotPage, YourBotsPage } from "./pages/bots";
import { CodingAgentPage } from "./pages/coding-agents";
import { ComputerDetail } from "./pages/computer-detail";
import { ComputersPage } from "./pages/computers";
import { DevicesPage } from "./pages/devices";
import { GeneralPage } from "./pages/general";
import { AddMcpPage, McpReviewPage } from "./pages/mcp";
import { ModelsBar, ModelsPage } from "./pages/models";
import { NotificationsPage } from "./pages/notifications";
import { TelegramPageTitle, TelegramRoutePage } from "./pages/telegram";
import { ProviderBar, ProviderPage } from "./pages/provider";
import { MakeSkillPage, UploadSkillPage, AddSkillPage, SkillPage, SkillReviewPage, SkillsPage } from "./pages/skills";
import { SignInMethodsPage } from "./pages/sign-in-methods";
import { UsagePage } from "./pages/usage";
import { EmailSection } from "./pages/email";
import { VaultPage } from "./pages/vault";
import {
  useCached,
  type SettingsPage,
  type SettingsPageProps,
  type SettingsParams,
  type SettingsTab,
} from "./settings-tab";

/** `1 key missing`, `2 keys missing`. */
const count = (n: number, one: string, more = `${one}s`) => `${n} ${n === 1 ? one : more}`;

/** One read of both lists when Settings opens, and no poll. The Apps page uses the same data. */
function useAppsStatus() {
  const apps = useApps().data?.connections ?? [];
  const servers = useMcpServers().data ?? [];
  const all = [...appsOfUser(apps, servers), ...servers.filter((s) => !s.app)];
  // An App also needs the User when only one of its accounts expired.
  const isExpired = (a: { status: string }) => a.status === "needs-sign-in";
  const expired = all.filter((a) => isExpired(a) || ("accounts" in a && appAccounts(a).some(isExpired))).length;
  const broken = all.filter((a) => a.status === "error").length;
  const connected = all.filter((a) => a.status === "connected").length;
  return {
    ...(connected ? { value: `${connected} connected` } : {}),
    ...(expired
      ? { attention: count(expired, "needs sign-in", "need sign-in") }
      : broken
        ? { attention: `${broken} not working` }
        : {}),
  };
}

function useNotificationsStatus() {
  const saved = useCached<NotificationSettings>(queryKeys.notificationSettings);
  const option = saved && NOTIFICATION_OPTIONS.find((o) => o.value === notificationChoice(saved));
  return option ? { value: option.label } : {};
}

function useBotsStatus() {
  const bots = useCached<readonly unknown[]>(queryKeys.bots);
  return bots?.length ? { value: String(bots.length) } : {};
}

function useUsageStatus() {
  const usage = useCached<UsageView>(queryKeys.usage(7));
  return useRemainingLimit(usage?.codingAgents.snapshots ?? []);
}

function useModelsStatus() {
  const main = useCached<ModelSlots>(queryKeys.modelSlots)?.main?.model.model;
  const vendors = useVendors().data ?? [];
  const missing = vendors.filter((v) => !v.hasKey).length;
  const broken = vendors.filter((v) => providerProblem(v)).length;
  if (missing) return { attention: count(missing, "key missing", "keys missing") };
  return broken
    ? { attention: count(broken, "provider to fix", "providers to fix") }
    : main
      ? { value: modelLabel(main) }
      : {};
}

function useSkillsStatus() {
  const skills = useCached<Skill[]>(queryKeys.skills);
  return skills?.length ? { value: `${skills.length} installed` } : {};
}

function useVaultStatus() {
  const secrets = useCached<SecretMetadata[]>(queryKeys.secrets);
  return secrets?.length ? { value: count(secrets.length, "secret") } : {};
}

function useComputersStatus() {
  const online = useCached<ComputersView>(queryKeys.computers)?.desktops.filter((d) => d.presence === "online").length;
  return online ? { value: `${online} online` } : {};
}

function McpTitle({ params }: { params: SettingsParams }) {
  const servers = useMcpServers().data ?? [];
  const server = servers.find((s) => s.id === params["mcp"]);
  if (!server) return "MCP server";
  // Each account of an App has its own review.
  const isOneOfMore = server.app && server.account && servers.some((s) => s.app === server.app && s.id !== server.id);
  return isOneOfMore ? `${server.name} · ${appAccountLabel(server.account!, server.name)}` : server.name;
}

function SkillsTitle({ params }: { params: SettingsParams }) {
  const source = useIsMobile() ? parseSkillLink(params["q"] ?? "") : null;
  return source?.source === "github" && !source.path ? source.repo : "Skills";
}

function SkillsList({ params, open }: SettingsPageProps) {
  const show = params["show"] ?? "";
  const q = params["q"] ?? "";
  return (
    <SkillsPage
      q={q}
      show={show}
      onShow={(next) => open({ show: next })}
      onQueryChange={(value) => open({ show, q: value }, { replace: true })}
      onAdd={(add) => open({ add })}
      onOpen={(skill) => open({ skill })}
      onReview={(review) => open({ add: "skill", review })}
      onCatalog={(review) => open({ add: "catalog", review, show, q })}
      onReviewUpdate={(skill) => open({ skill, review: "update" })}
    />
  );
}

function PairPage({ open }: SettingsPageProps) {
  const web = usePlatform().kind === "web";
  const done = (desktop: string) => open({ desktop, edit: "name" }, { replace: true });
  if (!web) return <PairDesktop onDone={done} />;
  return (
    <>
      <ComputersPage onOpen={open} onPair={() => open({ pair: "desktop" })} />
      <PairDesktop onDone={done} onClose={() => open({}, { replace: true })} />
    </>
  );
}

function PairTitle() {
  return usePlatform().kind === "web" ? "Computers" : "Pair a Desktop";
}

function PairDescription() {
  const { kind } = usePlatform();
  if (kind === "web") return null;
  return kind === "desktop"
    ? "Connect this Desktop to your account."
    : "Enter the 8-character code shown in the Duck Bot Desktop app.";
}

/** Not `view`: the Bot Panel and Tasks have a parameter with that name on the page below Settings. */
const CONNECTED_APPS = { show: "connected" };

/** Detail pages of Account. */
const SIGN_IN = { show: "sign-in" };
const DEVICES = { show: "devices" };
const AGENTS = { show: "agents" };

/** Settings → Models with the `Advanced` part open. */
const ADVANCED = "advanced";

const addProvider = (open: SettingsPageProps["open"]) => ({
  onCustom: (next: boolean) => open({ add: next ? "custom" : "provider" }, { replace: true }),
  onAdded: (provider: string) => open({ provider }, { replace: true }),
});

/** The `Bots` tab of Usage. */
const USAGE_BOTS = { show: "bots" };

/** One App. Back goes to the list that opened it. */
const appDetails = (from: SettingsParams): SettingsPage => ({
  when: { ...from, app: true },
  back: from,
  Page: ({ params, open }) => (
    <AppDetailsPage
      key={params["app"]}
      toolkit={params["app"]!}
      onBrowse={() => open({})}
      onOpenVault={() => open({}, { tab: "vault" })}
      onReview={(mcp) => open({ mcp })}
    />
  ),
});

/**
 * All Settings tabs, in the order of the design (Figma 09.01 G1 and 09.04 M1). A tab is here only
 * when its page exists. To add a tab or a page, add an entry: the shell does not change.
 */
export const SETTINGS_TABS: readonly SettingsTab[] = [
  {
    id: "account",
    group: "You",
    label: "Account",
    description: "Your sign-in and email on all devices.",
    icon: UserRound,
    pages: [
      // `confirmed` and the others: the return from `Confirm it's you` for `Download your data`.
      { reads: ["edit", "data", "confirmed", "confirmFailed", "error", "error_description"], Page: AccountPage },
      {
        when: SIGN_IN,
        // `linkFailed` is the provider, and Better Auth adds `error` and `error_description`.
        // `confirmed` and `confirmFailed`: the return from `Confirm it's you`.
        reads: ["edit", "linkFailed", "confirmed", "confirmFailed", "error", "error_description"],
        title: "Ways to sign in",
        Page: SignInMethodsPage,
      },
      {
        when: DEVICES,
        reads: ["confirmed", "confirmFailed", "error", "error_description"],
        title: "Where you're logged in",
        Page: DevicesPage,
      },
      { when: AGENTS, title: "Agents with access", Page: AgentsPage },
    ],
    settings: [
      { label: "Name and picture", words: ["photo", "avatar"] },
      {
        label: "Ways to sign in",
        words: ["sign-in methods", "Google", "GitHub", "password", "change password"],
        params: SIGN_IN,
      },
      {
        label: "Where you're logged in",
        words: ["devices", "sessions", "sign out", "phone", "Log out all"],
        params: DEVICES,
      },
      { label: "Agents with access", words: ["Coding Agent", "MCP"], params: AGENTS },
      { label: "Download your data", words: ["export", "ZIP", "copy"], params: { data: "download" } },
      { label: "Log out", words: ["sign out"] },
      { label: "Delete account" },
    ],
  },
  {
    id: "general",
    group: "You",
    label: "General",
    description: "How Duck Bot looks, its chat, and its clock on all devices.",
    icon: SlidersHorizontal,
    pages: [{ Page: GeneralPage }],
    settings: [
      { label: "Theme", words: ["dark", "light", "appearance"] },
      { label: "Send with", words: ["enter", "keyboard", "shortcut", "new line"], notOnMobile: true },
      { label: "Advanced Mode", words: ["steps", "thinking", "details"] },
      { label: "Time zone", words: ["clock", "city"] },
      { label: "Open at login", words: ["start", "launch", "restart"], desktopOnly: true },
    ],
  },
  {
    id: "notifications",
    useStatus: useNotificationsStatus,
    group: "You",
    label: "Notifications",
    description: "What Duck Bot tells you about, and on which device.",
    icon: Bell,
    pages: [
      { reads: ["edit"], narrowTitle: "below", Page: NotificationsPage },
      { when: { view: "telegram" }, title: TelegramPageTitle, narrowTitle: "below", Page: TelegramRoutePage },
    ],
    settings: [
      {
        label: "Tell me about",
        words: ["Notifications", "alerts", "Needs you", "Approvals", "Everything", "Routines", "Nothing", "mute"],
      },
      {
        label: "Devices",
        words: ["Notifications", "push", "This browser", "This Desktop", "This phone", "Send a test"],
      },
      { label: "Quiet hours", words: ["Notifications", "do not disturb", "night", "sleep", "mute"] },
      { label: "Telegram", words: ["Chat in other apps", "messaging", "BotFather"], params: { view: "telegram" } },
    ],
  },
  {
    id: "usage",
    useStatus: useUsageStatus,
    group: "You",
    label: "Usage",
    description: "What your Bots used and what your coding agents have left.",
    icon: Gauge,
    pages: [
      {
        reads: ["show"],
        Page: ({ params, open }) => (
          <UsagePage
            tab={params["show"] === USAGE_BOTS.show ? "bots" : "limits"}
            onTab={(tab) => open(tab === "bots" ? USAGE_BOTS : {}, { replace: true })}
            onPair={() => open({ pair: "desktop" }, { tab: "computers" })}
          />
        ),
      },
    ],
    settings: [
      { label: "Limits", words: ["Coding Agent", "percent left"] },
      { label: "5-hour limit", words: ["Warn me", "warning", "percent left"] },
      { label: "Weekly limit", words: ["Warn me", "warning", "percent left"] },
      { label: "Runs for each day", words: ["chart", "period", "Today", "7 days", "30 days"], params: USAGE_BOTS },
      { label: "Runs for each Bot", words: ["period"], params: USAGE_BOTS },
      { label: "Tokens for each provider", words: ["Models", "vendor", "period"], params: USAGE_BOTS },
    ],
  },
  {
    id: "bots",
    useStatus: useBotsStatus,
    group: "Bots",
    label: "Bots",
    icon: Bot,
    description: "Find your Bots and open a chat.",
    pages: [
      { title: "Bots", narrowTitle: "below", reads: ["q"], Page: ReadyBotsPage, BottomBar: BotsBar },
      {
        when: { ready: true },
        title: "Bots",
        narrowTitle: "content",
        reads: ["q", "add"],
        back: ({ q }) => ({ q: q ?? "" }),
        Page: ReadyDetailsPage,
      },
      {
        when: { show: "mine" },
        title: "Your Bots",
        narrowTitle: "below",
        reads: ["q"],
        Page: YourBotsPage,
        BottomBar: BotsBar,
      },
      { when: { sharedBot: true }, title: "Bots", narrowTitle: "content", Page: SharedBotPreview },
      {
        when: { bot: true },
        title: "Your Bots",
        reads: ["q", "delete", "share"],
        back: ({ q }) => ({ show: "mine", q: q ?? "" }),
        narrowTitle: "content",
        Page: YourBotPage,
      },
    ],
    settings: [{ label: "Your Bots", params: { show: "mine" } }],
  },
  {
    id: "models",
    group: "Bots",
    label: "Models",
    description: "How all your Bots think. Uses your own keys.",
    icon: Brain,
    useStatus: useModelsStatus,
    pages: [
      {
        reads: ["slot", "q", "show"],
        narrowTitle: "below",
        BottomBar: ModelsBar,
        Page: ({ params, open }) => (
          <ModelsPage
            slot={params["slot"]}
            q={params["q"] ?? ""}
            // Not a new history entry: Back would open the same page again after the picker closes.
            onSlot={(slot) =>
              open(
                {
                  ...(slot ? { slot } : {}),
                  ...(params["show"] === ADVANCED || isAdvancedSlot(params["slot"]) ? { show: ADVANCED } : {}),
                },
                { replace: true },
              )
            }
            advanced={params["show"] === ADVANCED}
            onAdvanced={(next) => open(next ? { show: ADVANCED } : {}, { replace: true })}
            onClearSearch={() => open({}, { replace: true })}
            onOpenProvider={(provider) => open({ provider })}
            onAddProvider={() => open({ add: "provider" })}
            onOpenAgent={(agent, computer) => open({ agent, computer })}
            onOpenComputers={() => open({}, { tab: "computers" })}
          />
        ),
      },
      {
        when: { add: "provider" },
        title: "Add provider",
        narrowTitle: "below",
        Page: ({ open }) => <AddProviderPage {...addProvider(open)} />,
      },
      {
        // `Add your own provider` is open on the page.
        when: { add: "custom" },
        title: "Add provider",
        narrowTitle: "below",
        Page: ({ open }) => <AddProviderPage {...addProvider(open)} custom />,
      },
      {
        when: { provider: true },
        reads: ["show", "q", "add"],
        BottomBar: ProviderBar,
        title: "Models",
        Page: ({ params, open }) => (
          <ProviderPage
            key={params["provider"]}
            vendor={params["provider"]!}
            show={params["show"]}
            q={params["q"] ?? ""}
            onView={(view) => open({ provider: params["provider"]!, ...view }, { replace: true })}
            addingModel={params["add"] === "model"}
            onAddModel={(next) =>
              open({ provider: params["provider"]!, ...(next ? { add: "model" } : {}) }, { replace: true })
            }
            onRemoved={() => open({}, { replace: true })}
          />
        ),
      },
      {
        // Also without `computer`: that address opens nothing, and the page says so.
        when: { agent: true },
        reads: ["computer"],
        Page: ({ params, open }) => (
          <CodingAgentPage
            key={`${params["agent"]}/${params["computer"]}`}
            agent={params["agent"]!}
            computer={params["computer"]}
            onBack={() => open({}, { replace: true })}
            onOpenComputers={() => open({}, { tab: "computers" })}
          />
        ),
      },
    ],
    settings: [
      { label: "Main model", words: ["Effort", "Speed", "Fast"] },
      { label: "Background model" },
      { label: "Backup model" },
      { label: "Coding agents", words: ["Claude Code", "Codex", "Antigravity", "computer"] },
      ...(UNPROVEN_SLOTS.includes("decision")
        ? []
        : [{ label: "Decision model", words: ["advanced", "Group", "Auto"], params: { show: ADVANCED } }]),
      { label: "Add provider", words: ["key", "vendor", "custom", "OpenAI-compatible"], params: { add: "provider" } },
    ],
  },
  {
    id: "apps",
    group: "Bots",
    label: "Apps",
    description: "Apps your Bots can use. Each Bot picks its own.",
    icon: Blocks,
    useStatus: useAppsStatus,
    pages: [
      {
        reads: ["q"],
        fill: true,
        Page: ({ params, open }) => (
          <AppsPage
            q={params["q"] ?? ""}
            onQueryChange={(q) => open({ q }, { replace: true })}
            onAddCustom={() => open({ add: "mcp" })}
            onOpenApp={(app) => open({ app })}
            onOpenConnected={() => open(CONNECTED_APPS)}
          />
        ),
      },
      appDetails(CONNECTED_APPS),
      appDetails({}),
      {
        when: CONNECTED_APPS,
        reads: ["q"],
        title: "Connected Apps",
        fill: true,
        Page: ({ params, open }) => (
          <ConnectedAppsPage
            q={params["q"] ?? ""}
            onQueryChange={(q) => open({ ...CONNECTED_APPS, q }, { replace: true })}
            onAddCustom={() => open({ add: "mcp" })}
            onOpenApp={(app) => open({ ...CONNECTED_APPS, app })}
            onOpenMcp={(mcp) => open({ mcp })}
            onBrowse={() => open({})}
          />
        ),
      },
      {
        when: { add: "mcp" },
        title: "Add custom MCP",
        description: "Connect any HTTPS MCP server. Bots use it after you review its tools.",
        Page: ({ open }) => <AddMcpPage onAdded={(mcp) => open({ mcp }, { replace: true })} />,
      },
      {
        when: { mcp: true },
        title: McpTitle,
        description: "Choose what each tool may do before Bots use it.",
        back: CONNECTED_APPS,
        Page: ({ params, open }) => (
          <McpReviewPage id={params["mcp"]!} onDone={() => open(CONNECTED_APPS)} onMissing={() => open({})} />
        ),
      },
    ],
    settings: [
      { label: "Connected Apps", params: CONNECTED_APPS },
      { label: "Composio key" },
      { label: "Add custom MCP", words: ["server"], params: { add: "mcp" } },
    ],
  },
  {
    id: "skills",
    group: "Bots",
    label: "Skills",
    description: "Skills teach your Bots how to do a task.",
    icon: BookOpen,
    useStatus: useSkillsStatus,
    pages: [
      { reads: ["q"], title: SkillsTitle, narrowTitle: "below", fill: true, Page: SkillsList },
      {
        when: { add: "catalog", review: true },
        narrowTitle: "content",
        reads: ["show", "q"],
        back: ({ show, q }) => ({ show: show ?? "", q: q ?? "" }),
        Page: ({ params, open }) => (
          <SkillReviewPage
            slug={params["review"]!}
            onRestart={() => open({}, { replace: true })}
            onInstalled={() => open({ skill: params["review"]! }, { replace: true })}
          />
        ),
      },
      {
        when: { show: "installed" },
        title: "Installed skills",
        narrowTitle: "below",
        reads: ["q"],
        fill: true,
        Page: SkillsList,
      },
      {
        when: { show: true },
        narrowTitle: "content",
        reads: ["q"],
        fill: true,
        Page: SkillsList,
      },
      {
        when: { skill: true, review: "update" },
        narrowTitle: "content",
        back: ({ skill }) => ({ skill: skill! }),
        Page: ({ params, open }) => (
          <SkillReviewPage
            slug={params["skill"]!}
            onRestart={() => open({ add: "skill" }, { replace: true })}
            onInstalled={() => open({ skill: params["skill"]! }, { replace: true })}
          />
        ),
      },
      {
        when: { skill: true },
        narrowTitle: "content",
        Page: ({ params, open }) => (
          <SkillPage
            key={params["skill"]}
            slug={params["skill"]!}
            onReview={(skill) => open({ skill, review: "update" })}
            onLeave={() => open({}, { replace: true })}
          />
        ),
      },
      {
        when: { add: "skill", review: true },
        narrowTitle: "content",
        back: { add: "skill" },
        Page: ({ params, open }) => (
          <SkillReviewPage
            slug={params["review"]!}
            onRestart={() => open({ add: "skill" }, { replace: true })}
            onInstalled={() => open({}, { replace: true })}
          />
        ),
      },
      {
        when: { add: "make", review: true },
        narrowTitle: "content",
        back: { add: "make" },
        Page: ({ params, open }) => (
          <SkillReviewPage
            upload
            slug={params["review"]!}
            onRestart={() => open({ add: "make" }, { replace: true })}
            onInstalled={() => open({}, { replace: true })}
          />
        ),
      },
      {
        when: { add: "make" },
        title: "Make with a Bot",
        back: { add: "skill" },
        Page: ({ open }) => <MakeSkillPage onReview={(review) => open({ add: "make", review })} />,
      },
      {
        when: { add: "upload", review: true },
        narrowTitle: "content",
        back: { add: "upload" },
        Page: ({ params, open }) => (
          <SkillReviewPage
            upload
            slug={params["review"]!}
            onRestart={() => open({ add: "upload" }, { replace: true })}
            onInstalled={() => open({}, { replace: true })}
          />
        ),
      },
      {
        when: { add: "upload" },
        narrowTitle: "content",
        Page: ({ open }) => <UploadSkillPage onReview={(review) => open({ add: "upload", review })} />,
      },
      {
        when: { add: "skill" },
        title: "Add a skill",
        description: "You pick which Bots use it after it installs.",
        Page: ({ open }) => (
          <AddSkillPage
            onMake={() => open({ add: "make" })}
            onUpload={() => open({ add: "upload" })}
            onReview={(review) => open({ add: "skill", review })}
          />
        ),
      },
    ],
    settings: [
      { label: "Installed Skills", params: { show: "installed" } },
      { label: "Add a skill", words: ["GitHub"], params: { add: "skill" } },
    ],
  },
  {
    id: "email",
    group: "Bots",
    label: "Email",
    description: "Email addresses for your Bots.",
    icon: Mail,
    pages: [
      { Page: EmailSection, narrowTitle: "below", reads: ["add"] },
      { Page: EmailSection, narrowTitle: "below", when: { show: "setup" }, title: "Set up email" },
    ],
    settings: [
      { label: "Email service", words: ["Resend", "Cloudflare Email", "Bot address", "domain"] },
      { label: "Allowed senders" },
    ],
  },
  {
    id: "vault",
    group: "Bots",
    label: "Vault",
    description: "Keys your Bots use. Bots never see the values.",
    icon: KeyRound,
    useStatus: useVaultStatus,
    pages: [{ fill: true, Page: () => <VaultPage /> }],
    settings: [
      { label: "Secrets", words: ["keys", "tokens"] },
      { label: "Secret manager", words: ["Infisical"] },
    ],
  },
  {
    id: "computers",
    group: "Bots",
    label: "Computers",
    description: "Where Bots run commands, Skills and coding agents.",
    icon: Monitor,
    useStatus: useComputersStatus,
    pages: [
      {
        reads: ["add"],
        narrowTitle: "below",
        Page: ({ params, open }) => (
          <ComputersPage
            onOpen={open}
            onPair={() => open({ pair: "desktop" })}
            addCloud={params["add"] === "cloud"}
            onAddCloud={(on) => open(on ? { add: "cloud" } : {}, { replace: !on })}
          />
        ),
      },
      {
        when: { desktop: true },
        reads: ["edit", "remove"],
        title: "Computers",
        narrowTitle: "content",
        Page: ComputerDetail,
      },
      {
        when: { computer: true },
        reads: ["edit", "remove"],
        title: "Computers",
        narrowTitle: "content",
        Page: ComputerDetail,
      },
      {
        when: { pair: "desktop" },
        title: PairTitle,
        description: PairDescription,
        Page: PairPage,
      },
    ],
    settings: [
      { label: "Desktops", words: ["Folder access"] },
      { label: "Pair a Desktop", params: { pair: "desktop" } },
      { label: "Cloud computers", words: ["Instabox"] },
      { label: "Connect Instabox", params: { add: "cloud" } },
      { label: "Pause all Runs", words: ["stop"] },
    ],
  },
];

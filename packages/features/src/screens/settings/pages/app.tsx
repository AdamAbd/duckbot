import {
  useApp,
  useApps,
  useAppsWebhook,
  useBots,
  usePlatform,
  useRoutines,
  useSecrets,
  useSettingsOfBots,
} from "@duckbot/data";
import {
  COMPOSIO_WEBHOOK_SECRET_NAME,
  type AppConnection,
  type AppDetails,
  type AppToolGroup,
  type Bot,
} from "@duckbot/domain";
import {
  Box,
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  DuckAvatar,
  Icon,
  InlineEmpty,
  ListCard,
  ListRow,
  ListSection,
  Text,
  copyText,
  toast,
  type ListSectionItem,
} from "@duckbot/ui";
import { ArrowRight, Ellipsis, ExternalLink } from "lucide-react";
import { useRef, useState } from "react";
import { ACTION_CLASS_LABELS } from "../../bot/policy-model";
import { botCharacter } from "../../bots/contacts";
import { useGiveFirstPrompt } from "../../chat/first-prompt";
import { appPrompts } from "../app-prompts";
import { appLogo, relativeDay } from "../catalog";
import { useOverlayNavigation } from "../navigation";
import { LoadingRows, Logo, RetryButton } from "../parts";
import { ConnectButton, DisconnectDialog, NotLoaded, useConnectFlow, useSyncConnections } from "./app-connect";

/** The Bots that can use one App: it is on for a Bot until the User turns it off. */
function useBotsWithApp(toolkit: string) {
  const bots = useBots();
  const list = bots.data ?? [];
  const settings = useSettingsOfBots(list.map((b) => b.slug));
  return {
    bots: list.filter((_, i) => settings[i]?.data && !settings[i].data.disabledApps.includes(toolkit)),
    isPending: bots.isPending || settings.some((s) => s.isPending),
    isError: bots.isError || settings.some((s) => s.isError),
    retry: () => Promise.all([bots.refetch(), ...settings.filter((s) => s.isError).map((s) => s.refetch())]),
  };
}

const toolCount = (n: number) => `${n} ${n === 1 ? "tool" : "tools"}`;

function toolRow({ actionClass, count, examples }: AppToolGroup): ListSectionItem {
  if (actionClass === null)
    return {
      id: "other",
      title: "Other",
      description: "Duck Bot cannot tell what these change. A Bot never runs one without your Approval.",
      value: toolCount(count),
    };
  const more = count > examples.length && examples.length > 0 ? " and more" : "";
  return {
    id: actionClass,
    title: ACTION_CLASS_LABELS[actionClass],
    description: examples.length ? `${examples.join(", ")}${more}` : undefined,
    value: toolCount(count),
  };
}

function WhatItCanDo({ details }: { details: ReturnType<typeof useApp> }) {
  if (details.isPending)
    return (
      <ListSection legend="What it can do">
        <LoadingRows rows={3} />
      </ListSection>
    );
  if (details.isError)
    return (
      <InlineEmpty title="What it can do did not load" description="You can connect the App after this loads.">
        <RetryButton onRetry={() => details.refetch()} />
      </InlineEmpty>
    );
  const { tools, name } = details.data;
  if (!tools)
    return (
      <ListSection legend="What it can do">
        <Text className="text-sm text-muted-foreground">
          {`Duck Bot does not have the tool list of ${name}. The Policy of each Bot still applies to every tool.`}
        </Text>
      </ListSection>
    );
  return (
    <Box className="flex flex-col gap-1.5">
      <ListSection legend="What it can do" items={tools.map(toolRow)} />
      <Text className="text-sm text-muted-foreground">The Policy of each Bot decides what it can do on its own.</Text>
    </Box>
  );
}

/** Before the connection: a Bot at work. */
function Example({ prompt }: { prompt: string }) {
  return (
    <Box className="flex flex-row items-end gap-3 rounded-surface bg-muted p-6">
      <DuckAvatar character="chief-of-staff" size={52} />
      <Box className="min-w-0 flex-1 items-end">
        <Text className="ml-auto w-fit rounded-surface bg-primary px-3.5 py-2 text-sm text-primary-foreground">
          {prompt}
        </Text>
      </Box>
    </Box>
  );
}

function Prompts({ prompts, onStart }: { prompts: readonly string[]; onStart: (prompt: string) => void }) {
  return (
    <Box className="rounded-surface bg-muted p-4">
      <ListCard>
        {prompts.map((prompt) => (
          <ListRow key={prompt} title={prompt} value={<Icon as={ArrowRight} />} onSelect={() => onStart(prompt)} />
        ))}
      </ListCard>
    </Box>
  );
}

function UsedBy({ used, onOpen }: { used: ReturnType<typeof useBotsWithApp>; onOpen: (bot: Bot) => void }) {
  if (used.isPending)
    return (
      <ListSection legend="Used by">
        <LoadingRows rows={1} />
      </ListSection>
    );
  if (used.isError)
    return (
      <InlineEmpty title="Bots did not load">
        <RetryButton onRetry={used.retry} />
      </InlineEmpty>
    );
  if (used.bots.length === 0)
    return (
      <ListSection legend="Used by">
        <Text className="text-sm text-muted-foreground">No Bot uses it. Turn it on in the Apps page of a Bot.</Text>
      </ListSection>
    );
  return (
    <ListSection
      legend="Used by"
      items={used.bots.map((bot) => ({
        id: bot.id,
        media: <DuckAvatar character={botCharacter(bot)} size={20} />,
        title: bot.name,
        chevron: true,
        onSelect: () => onOpen(bot),
      }))}
    />
  );
}

/** Composio sends the events of a Trigger to this address. The page never has the value of the signing Secret. */
function Webhook({ onOpenVault }: { onOpenVault: () => void }) {
  const webhook = useAppsWebhook();
  const secrets = useSecrets();
  const saved = secrets.data?.some((s) => s.name === COMPOSIO_WEBHOOK_SECRET_NAME) ?? false;
  if (webhook.isPending)
    return (
      <ListSection legend="Trigger webhook">
        <LoadingRows rows={1} />
      </ListSection>
    );
  if (webhook.isError)
    return (
      <InlineEmpty title="The webhook address did not load">
        <RetryButton onRetry={() => webhook.refetch()} />
      </InlineEmpty>
    );
  const { url } = webhook.data;
  const copy = async () => {
    if (await copyText(url)) toast.success("Webhook address copied");
    else toast.error("Could not copy the address. Select it and copy it.");
  };
  return (
    <ListSection
      legend="Trigger webhook"
      items={[
        {
          id: "address",
          title: "Webhook address",
          description: <Text className="text-sm break-all text-muted-foreground select-text">{url}</Text>,
          actions: (
            <Button variant="outline" size="sm" aria-label="Copy webhook address" onClick={() => void copy()}>
              Copy
            </Button>
          ),
        },
        {
          id: "secret",
          title: "Signing Secret",
          description: saved
            ? "It is in the Vault."
            : `Composio shows it when you add the address. Save it in the Vault with the name ${COMPOSIO_WEBHOOK_SECRET_NAME} and the site backend.composio.dev.`,
          actions: (
            <Button variant="outline" size="sm" onClick={onOpenVault}>
              Open Vault
            </Button>
          ),
        },
      ]}
    />
  );
}

/** Only an App with a Trigger needs the webhook. */
function TriggerWebhook({ toolkit, onOpenVault }: { toolkit: string; onOpenVault: () => void }) {
  const triggers = useRoutines().data?.triggers ?? [];
  return triggers.some((t) => t.app.toLowerCase() === toolkit) ? <Webhook onOpenVault={onOpenVault} /> : null;
}

function accountRow(app: AppConnection): ListSectionItem {
  const title = app.accountLabel ?? `${app.name} account`;
  if (app.status === "connected")
    return {
      id: "account",
      title,
      description: app.connectedAt ? `Connected ${relativeDay(app.connectedAt)}` : "Connected",
    };
  return {
    id: "account",
    title,
    value: app.status === "error" ? "Not working" : app.connectedAt ? "Sign in again" : "Sign-in not finished",
    valueTone: "destructive",
  };
}

const listDay = (day: string) =>
  new Date(`${day}T12:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });

function information(details: AppDetails | undefined): ListSectionItem[] {
  return [
    { id: "source", title: "Connects with", value: "Composio" },
    ...(details?.tools
      ? [{ id: "list", title: "Tool list", value: `Public Composio list, ${listDay(details.toolsCheckedOn)}` }]
      : []),
  ];
}

/** One App (Figma G26, G32, M29): what it can do before `Connect`, then its account, its Bots and three prompts. */
export function AppDetailsPage({
  toolkit,
  onBrowse,
  onOpenVault,
}: {
  toolkit: string;
  onBrowse: () => void;
  onOpenVault: () => void;
}) {
  const apps = useApps();
  const details = useApp(toolkit);
  const used = useBotsWithApp(toolkit);
  const nav = useOverlayNavigation();
  const platform = usePlatform();
  const giveFirstPrompt = useGiveFirstPrompt();
  const flow = useConnectFlow(apps.data);
  const [disconnecting, setDisconnecting] = useState<AppConnection | null>(null);
  const started = useRef(false);
  useSyncConnections(apps.data, flow.waiting !== null);

  if (apps.isPending) return <LoadingRows rows={4} />;
  if (apps.isError) return <NotLoaded onRetry={() => apps.refetch()} />;
  const app = apps.data.catalog.find((a) => a.toolkit === toolkit);
  if (!app)
    return (
      <InlineEmpty title="Duck Bot does not have this App">
        <Button variant="outline" onClick={onBrowse}>
          Browse Apps
        </Button>
      </InlineEmpty>
    );

  const connection = apps.data.connections.find((c) => c.toolkit === toolkit);
  const connected = connection?.status === "connected";
  const prompts = appPrompts(app);
  const bot = used.bots.find((b) => b.role === "chief-of-staff") ?? used.bots[0];
  const openChat = (prompt?: string) => {
    if (!bot || started.current) return;
    started.current = true;
    if (prompt) giveFirstPrompt(bot.slug, prompt);
    nav.navigate(`/chat/${bot.slug}`);
  };
  const waiting = flow.waiting;
  return (
    <Box className="flex flex-col gap-6">
      <Box className="flex flex-row flex-wrap items-center gap-4">
        <Box className="flex size-14 shrink-0 flex-row items-center justify-center rounded-full border border-border bg-card">
          <Logo app={appLogo(toolkit)} name={app.name} size={28} />
        </Box>
        <Box className="flex min-w-0 flex-1 flex-col">
          <Text as="h3" className="text-2xl font-semibold">
            {app.name}
          </Text>
          <Text className="text-sm text-muted-foreground">{app.description}</Text>
        </Box>
        <Box className="flex flex-row items-center gap-2">
          {connected ? (
            <Button size="sm" disabled={!bot} onClick={() => openChat()}>
              Try in chat
            </Button>
          ) : (
            <ConnectButton
              primary
              label={connection ? "Sign in" : "Connect"}
              name={app.name}
              toolkit={toolkit}
              flow={flow}
              disabled={!details.data}
            />
          )}
          {connection ? (
            <DropdownMenu>
              <DropdownMenuTrigger
                render={
                  <Button variant="ghost" size="icon-sm" aria-label={`${app.name} options`}>
                    <Icon as={Ellipsis} />
                  </Button>
                }
              />
              <DropdownMenuContent align="end">
                <DropdownMenuItem variant="destructive" onSelect={() => setDisconnecting(connection)}>
                  Disconnect
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          ) : null}
        </Box>
      </Box>
      {flow.error ? (
        <Box role="alert">
          <Text className="text-sm text-destructive">{flow.error}</Text>
        </Box>
      ) : null}
      {waiting ? (
        <Box className="flex flex-row flex-wrap items-center gap-2">
          <Text className="text-sm text-muted-foreground">Finish the sign-in on the page that opened.</Text>
          {/* The same link: the browser can block the first page, and a new link is a second sign-in. */}
          <Button variant="link" size="sm" onClick={() => void platform.openExternal(waiting.url)}>
            Open it again
            <Icon as={ExternalLink} className="size-3.5" />
          </Button>
        </Box>
      ) : null}
      {!connected ? <Example prompt={prompts[0]} /> : bot ? <Prompts prompts={prompts} onStart={openChat} /> : null}
      {connection ? <ListSection legend="Account" items={[accountRow(connection)]} /> : null}
      <WhatItCanDo details={details} />
      {connection ? (
        <UsedBy used={used} onOpen={(b) => nav.navigate(`/chat/${b.slug}?panel=profile&view=apps`)} />
      ) : null}
      {connection ? <TriggerWebhook toolkit={toolkit} onOpenVault={onOpenVault} /> : null}
      <ListSection legend="Information" items={information(details.data)} />
      {flow.dialog}
      <DisconnectDialog app={disconnecting} onClose={() => setDisconnecting(null)} />
    </Box>
  );
}

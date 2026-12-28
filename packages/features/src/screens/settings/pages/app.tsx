import { useApp, useApps, useAppsWebhook, usePlatform, useRoutines, useSecrets } from "@duckbot/data";
import { COMPOSIO_WEBHOOK_SECRET_NAME, type AppConnection, type AppDetails, type AppToolGroup } from "@duckbot/domain";
import {
  Box,
  Button,
  DetailHeader,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  DuckAvatar,
  Icon,
  InlineEmpty,
  ListSection,
  LogoTile,
  Text,
  copyText,
  toast,
  type ListSectionItem,
} from "@duckbot/ui";
import { Ellipsis, ExternalLink } from "lucide-react";
import { useState } from "react";
import { ACTION_CLASS_LABELS } from "../../bot/policy-model";
import { appPrompts } from "../app-prompts";
import { appLogo, relativeDay } from "../catalog";
import { LoadingRows, RetryButton } from "../parts";
import {
  COMPOSIO_HOST,
  ConnectButton,
  DisconnectDialog,
  NotLoaded,
  connectionProblem,
  useConnectFlow,
  useSyncConnections,
} from "./app-connect";
import { Prompts, UsedBy, useBotsWith, usePromptChat } from "./detail-parts";

const toolCount = (n: number) => `${n} ${n === 1 ? "tool" : "tools"}`;

function toolRow({ actionClass, count, examples }: AppToolGroup): ListSectionItem {
  if (actionClass === null)
    return {
      id: "other",
      title: "Other",
      description:
        "The names do not say what these change. A Bot asks you first, unless Composio marks the tool as read-only.",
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
            : `Composio shows it when you add the address. Save it in the Vault with the name ${COMPOSIO_WEBHOOK_SECRET_NAME} and the site ${COMPOSIO_HOST}.`,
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
  const routines = useRoutines();
  if (routines.isError)
    return (
      <InlineEmpty title="Triggers did not load">
        <RetryButton onRetry={() => routines.refetch()} />
      </InlineEmpty>
    );
  const triggers = routines.data?.triggers ?? [];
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
    value: connectionProblem(app),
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
  const used = useBotsWith((settings) => !settings.disabledApps.includes(toolkit));
  const chat = usePromptChat(used);
  const platform = usePlatform();
  const flow = useConnectFlow(apps.data);
  const [disconnecting, setDisconnecting] = useState<AppConnection | null>(null);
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
  const { bot, openChat } = chat;
  const waiting = flow.waiting;
  return (
    <Box className="flex flex-col gap-6">
      <DetailHeader
        media={<LogoTile app={appLogo(toolkit)} name={app.name} size={56} />}
        title={app.name}
        description={app.description}
        action={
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
        }
      />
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
      <UsedBy legend={connection ? "Used by" : "Bots that can use it"} used={used} view="apps" />
      <TriggerWebhook toolkit={toolkit} onOpenVault={onOpenVault} />
      <ListSection legend="Information" items={information(details.data)} />
      {flow.dialog}
      <DisconnectDialog app={disconnecting} onClose={() => setDisconnecting(null)} />
    </Box>
  );
}

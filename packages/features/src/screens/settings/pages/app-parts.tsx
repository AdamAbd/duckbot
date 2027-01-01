import { useAppsWebhook, useRoutines, useSecrets } from "@duckbot/data";
import { ACTION_CLASS_LABELS, COMPOSIO_WEBHOOK_SECRET_NAME, type AppToolGroup } from "@duckbot/domain";
import {
  Box,
  PLATFORM,
  ExampleBackdrop,
  useIsMobile,
  AppLogo,
  Button,
  DuckAvatar,
  InlineEmpty,
  ListSection,
  Text,
  copyText,
  toast,
  type ListSectionItem,
} from "@duckbot/ui";
import { useState } from "react";
import { LoadingRows, RetryButton, failedToLoad } from "../parts";
import { COMPOSIO_HOST } from "./app-connect";

/** Parts that the page of a Composio App and the page of an MCP App have. */

export const toolCount = (n: number) => `${n} ${n === 1 ? "tool" : "tools"}`;

export function toolRow({ actionClass, count, examples }: AppToolGroup): ListSectionItem {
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

/** Before the connection: a Bot at work. */
export function Example({ prompt, toolkit }: { prompt: string; toolkit: string }) {
  const narrow = useIsMobile();
  const [more, setMore] = useState(false);
  const native = (PLATFORM as string) === "native";
  const notion = toolkit === "notion";
  const gmail = toolkit === "gmail";
  const results = notion
    ? [
        ["Pricing page", "Due Monday"],
        ["Launch video", "Due Tuesday"],
      ]
    : gmail
      ? [
          ["Sarah Kwan", "Can we move the demo?"],
          ["Acme Corp", "Contract, last page"],
        ]
      : [];
  return (
    <>
      <Box
        className={
          native
            ? "relative gap-3.5 overflow-hidden rounded-surface p-4"
            : "relative isolate flex flex-col gap-3.5 overflow-hidden rounded-surface p-4 md:px-8 md:py-7"
        }
      >
        <ExampleBackdrop kind="app" />
        <Text className="self-end rounded-surface bg-primary px-3.5 py-2 text-primary-foreground">
          {notion ? "Which tasks are late?" : prompt}
        </Text>
        <Box className="flex flex-row items-end gap-2">
          <DuckAvatar character="chief-of-staff" size={narrow || native ? 52 : 88} />
          {results.length ? (
            <Box
              className={
                native
                  ? "min-w-0 flex-1 gap-2.5 rounded-surface bg-card p-3.5"
                  : "flex min-w-0 flex-1 flex-col gap-2.5 rounded-surface bg-card p-3.5 md:max-w-90"
              }
            >
              <Text>{notion ? "Two tasks are late." : "Two emails need you."}</Text>
              {results.map(([title, note]) => (
                <Box key={title} className="flex flex-row items-center gap-2.5">
                  <Box className="flex size-7 items-center justify-center rounded-full border border-border">
                    <AppLogo app={notion ? "notion" : "gmail"} size={14} />
                  </Box>
                  <Box className="min-w-0 flex-1">
                    <Text className="font-medium">{title}</Text>
                    <Text className="text-muted-foreground">{note}</Text>
                  </Box>
                </Box>
              ))}
            </Box>
          ) : null}
        </Box>
      </Box>
      {notion ? (
        <Text>
          Your Bots can find pages, read databases and add notes. They ask before they change a page.{" "}
          {more ? "You can review each tool before a Bot uses it. " : null}
          {(PLATFORM as string) === "native" ? (
            <Text role="button" onPress={() => setMore(!more)} className="font-medium underline">
              {more ? "Less" : "More"}
            </Text>
          ) : (
            <Button variant="link" className="h-auto! p-0 underline" onClick={() => setMore(!more)}>
              {more ? "Less" : "More"}
            </Button>
          )}
        </Text>
      ) : null}
    </>
  );
}

/** Composio sends the events of a Trigger to this address. The page never has the value of the signing Secret. */
function Webhook({ onOpenVault }: { onOpenVault: () => void }) {
  const webhook = useAppsWebhook();
  const secrets = useSecrets();
  const saved = secrets.data?.some((s) => s.name === COMPOSIO_WEBHOOK_SECRET_NAME) ?? false;
  if (failedToLoad(webhook))
    return (
      <InlineEmpty title="The webhook address did not load">
        <RetryButton onRetry={() => webhook.refetch()} />
      </InlineEmpty>
    );
  if (!webhook.data)
    return (
      <ListSection legend="Trigger webhook">
        <LoadingRows rows={1} />
      </ListSection>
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
export function TriggerWebhook({ toolkit, onOpenVault }: { toolkit: string; onOpenVault: () => void }) {
  const routines = useRoutines();
  if (failedToLoad(routines))
    return (
      <InlineEmpty title="Triggers did not load">
        <RetryButton onRetry={() => routines.refetch()} />
      </InlineEmpty>
    );
  const triggers = routines.data?.triggers ?? [];
  return triggers.some((t) => t.app.toLowerCase() === toolkit) ? <Webhook onOpenVault={onOpenVault} /> : null;
}

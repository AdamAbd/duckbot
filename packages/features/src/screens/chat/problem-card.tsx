import { entryProvider } from "@duckbot/domain";
import { useApps, useMcpServers, useVendors } from "@duckbot/data";
import { ErrorCard } from "@duckbot/ui";
import { useEffect } from "react";
import { useSearchUpdater } from "../../navigation";
import { dayKey, hm, shortDay, useTimezone } from "../desk/shared";
import { providerProblem } from "../settings/catalog";
import { settingsParams } from "../settings/settings-route";
import type { SettingsParams } from "../settings/settings-tab";
import type { TurnProblem } from "./thread-model";

/**
 * Why a Turn failed: one card with one button. The button repairs the problem first, if the User can
 * repair it. After that, or for all other problems, it is `Try again`.
 *
 * `onRetry` is only for the newest reply. Work that must not start again has none.
 */
export function ProblemCard({ problem, onRetry }: { problem: TurnProblem; onRetry?: (() => void) | undefined }) {
  switch (problem.kind) {
    case "model-key":
      return <ModelKeyCard vendor={problem.vendor} onRetry={onRetry} />;
    case "app":
      return <AppSignInCard app={problem.app} name={problem.name} onRetry={onRetry} />;
    case "mcp":
      return <McpCard problem={problem} onRetry={onRetry} />;
    case "model":
      return <Failed description={problem.description} onRetry={onRetry} />;
    case "failed":
      return <Failed description="Something went wrong on my side." onRetry={onRetry} />;
    case "failover":
      return (
        <ErrorCard
          title="Main model hit a rate limit"
          description="Your backup model is answering instead. Nothing was lost."
        />
      );
  }
}

export function useOpenSettings() {
  const setSearch = useSearchUpdater();
  return (tab: string, params?: SettingsParams) =>
    setSearch(Object.fromEntries(Object.entries(settingsParams(tab, params)).map(([k, v]) => [k, v ?? undefined])));
}

const Failed = ({ description, onRetry }: { description: string; onRetry?: (() => void) | undefined }) => (
  <ErrorCard title="Couldn't finish" description={description} {...(onRetry ? { onRetry } : {})} />
);

/** The newest state: the cached list can be from before the failure. */
function useFresh(query: { refetch: () => unknown; isFetchedAfterMount: boolean }): boolean {
  const { refetch, isFetchedAfterMount } = query;
  useEffect(() => void refetch(), [refetch]);
  return isFetchedAfterMount;
}

function ModelKeyCard({ vendor, onRetry }: { vendor: string | null; onRetry?: (() => void) | undefined }) {
  const openSettings = useOpenSettings();
  const vendors = useVendors();
  const fresh = useFresh(vendors);
  const entry = vendors.data?.find((v) => entryProvider(v) === vendor);
  if (fresh && entry && !providerProblem(entry))
    return <Failed description={onRetry ? "The key works now." : "The model key did not work."} onRetry={onRetry} />;
  return (
    <ErrorCard
      title="Model key unavailable"
      description="Check the key for this provider."
      retryLabel="Update key"
      onRetry={() => openSettings("models", entry && { provider: entryProvider(entry) })}
    />
  );
}

function AppSignInCard({ app, name, onRetry }: { app: string; name: string; onRetry?: (() => void) | undefined }) {
  const openSettings = useOpenSettings();
  const apps = useApps();
  const fresh = useFresh(apps);
  if (fresh && apps.data?.connections.some((a) => a.toolkit === app && a.status === "connected"))
    return onRetry ? <Failed description={`${name} is connected again.`} onRetry={onRetry} /> : null;
  return (
    <ErrorCard
      title={`${name} is disconnected`}
      description={`Your ${name} sign-in expired.`}
      retryLabel={`Reconnect ${name}`}
      onRetry={() => openSettings("apps", { show: "connected", app })}
    />
  );
}

function McpCard({
  problem: { server, name, reason, resetsAt },
  onRetry,
}: {
  problem: Extract<TurnProblem, { kind: "mcp" }>;
  onRetry?: (() => void) | undefined;
}) {
  const zone = useTimezone();
  if (reason === "sign-in") return <McpSignInCard server={server} name={name} onRetry={onRetry} />;
  if (reason === "not-connected")
    return (
      <ErrorCard
        title={`${name} did not connect`}
        description="The server did not answer correctly."
        {...(onRetry ? { onRetry } : {})}
      />
    );
  const key = resetsAt && dayKey(resetsAt, zone);
  const day = key && key !== dayKey(new Date(), zone) ? `${shortDay(key)}, ` : "at ";
  return (
    <ErrorCard
      title={`${name} reached its limit`}
      description={
        resetsAt ? `It works again ${day}${hm(resetsAt, zone)}.` : `${name} did not say when it works again.`
      }
    />
  );
}

function McpSignInCard({
  server,
  name,
  onRetry,
}: {
  server: string;
  name: string;
  onRetry?: (() => void) | undefined;
}) {
  const openSettings = useOpenSettings();
  const servers = useMcpServers();
  const fresh = useFresh(servers);
  if (fresh && servers.data?.some((s) => s.id === server && s.status === "connected"))
    return onRetry ? <Failed description={`${name} is connected again.`} onRetry={onRetry} /> : null;
  return (
    <ErrorCard
      title={`${name} did not connect`}
      description={`Your ${name} sign-in expired.`}
      retryLabel={`Reconnect ${name}`}
      onRetry={() => openSettings("apps", { mcp: server })}
    />
  );
}

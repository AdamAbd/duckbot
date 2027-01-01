import { ApiError, useConsentInfo, useDecideConsent, usePlatform } from "@duckbot/data";
import { AuthLayout, Box, Button, Checkbox, Label, Spinner, Text, ThreadCard } from "@duckbot/ui";
import { useState } from "react";
import { useFeaturesConfig } from "../../app/config";
import { useNavigation } from "../../navigation";
import { errorMessage } from "../settings/parts";
import { pageOAuthQuery } from "./raw-search";

/**
 * `/oauth/consent` (M7): an external Coding Agent asks for access to the MCP Control Plane.
 * Better Auth sends the browser here with a signed query. The User can untick scopes, then
 * allows or denies; the server answers with the agent's redirect URL (with a code or an error).
 * The card says what the agent can never do.
 */

export function ConsentScreen() {
  const nav = useNavigation();
  const config = useFeaturesConfig();
  const platform = usePlatform();
  const oauthQuery = pageOAuthQuery(nav.search);
  const clientId = nav.search.client_id;
  const requested = nav.search.scope;
  const info = useConsentInfo(clientId ? { client_id: clientId, ...(requested ? { scope: requested } : {}) } : null);
  const decide = useDecideConsent();
  const [off, setOff] = useState<ReadonlySet<string>>(new Set());

  const leave = (url: string) => {
    if (url.startsWith("/")) nav.navigate(url, { replace: true });
    else (config.openInPlace ?? ((u: string) => void platform.openExternal(u)))(url);
  };
  const answer = (accept: boolean) => {
    if (!oauthQuery || !info.data) return;
    const scope = info.data.scopes
      .map((s) => s.scope)
      .filter((s) => !off.has(s))
      .join(" ");
    decide.mutate(
      { accept, oauthQuery, ...(accept && off.size > 0 ? { scope } : {}) },
      { onSuccess: ({ url }) => (url === null ? undefined : leave(url)) },
    );
  };

  // The server refused the link: its signature is wrong or too old.
  const expired = decide.error instanceof ApiError && decide.error.status === 400;
  let body;
  if (!oauthQuery || !clientId || expired) {
    body = <ThreadCard title="This link has expired" description="Start again from the agent." />;
  } else if (info.isLoading) {
    body = <Spinner />;
  } else if (!info.data) {
    body = <ThreadCard title="Unknown agent" description="Start again from the agent." />;
  } else if (decide.data?.url === null) {
    // Without an address that the agent registered, the browser stays here.
    body = (
      <ThreadCard title="Access denied" description={`${info.data.name} has no access. You can close this page.`} />
    );
  } else {
    const d = info.data;
    // After the answer the browser leaves the page: the buttons stay locked until then.
    const waiting = decide.isPending || decide.isSuccess;
    const accepts = decide.variables?.accept === true;
    const none = d.scopes.every((s) => off.has(s.scope));
    const title = `Allow ${d.name} to use Duck Bot?`;
    const deny = { disabled: waiting, loading: waiting && !accepts, loadingLabel: "Denying…" };
    const allow = { disabled: waiting || none, loading: waiting && accepts, loadingLabel: "Allowing…" };
    const web = platform.kind === "web";
    const permissions = (
      <Box className={web ? "flex flex-col gap-3" : "flex flex-col gap-2"}>
        {d.scopes.map((s) => (
          <Box key={s.scope} className="flex flex-row items-center gap-2">
            <Checkbox
              id={`scope-${s.scope}`}
              checked={!off.has(s.scope)}
              onCheckedChange={(on: boolean) =>
                setOff((prev) => {
                  const next = new Set(prev);
                  if (on === true) next.delete(s.scope);
                  else next.add(s.scope);
                  return next;
                })
              }
            />
            <Label htmlFor={`scope-${s.scope}`} className="text-sm font-normal">
              {s.label}
            </Label>
          </Box>
        ))}
        {decide.error ? <Text className="text-sm text-destructive">{errorMessage(decide.error)}</Text> : null}
      </Box>
    );
    body = web ? (
      <Box className="mx-auto flex w-full max-w-[352px] flex-col gap-6">
        <Box className="flex flex-col gap-2">
          <Text className="text-sm text-muted-foreground">Coding agent</Text>
          <Text className="text-sm font-semibold">{title}</Text>
          <Text className="text-sm text-muted-foreground">{d.never}</Text>
        </Box>
        {permissions}
        <Box className="flex flex-row gap-3">
          <Button className="flex-1" variant="outline" {...deny} onClick={() => answer(false)}>
            Deny
          </Button>
          <Button className="flex-1" {...allow} onClick={() => answer(true)}>
            Allow
          </Button>
        </Box>
      </Box>
    ) : (
      <ThreadCard
        meta="Coding agent"
        title={title}
        description={d.never}
        secondaryAction={{ ...deny, label: "Deny", onAction: () => answer(false) }}
        primaryAction={{ ...allow, label: "Allow", onAction: () => answer(true) }}
      >
        {permissions}
      </ThreadCard>
    );
  }
  return (
    <AuthLayout>
      <Box className="w-full max-w-[400px]">{body}</Box>
    </AuthLayout>
  );
}

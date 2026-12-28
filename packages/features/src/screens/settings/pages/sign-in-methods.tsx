import { ApiError, queryKeys, useApiClient, useMe, type AppsResponse } from "@duckbot/data";

import {
  AppLogo,
  Box,
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  Icon,
  ListSection,
  Text,
  toast,
} from "@duckbot/ui";
import { useQuery } from "@tanstack/react-query";
import { Ellipsis, Mail } from "lucide-react";
import { useEffect, useEffectEvent, useState } from "react";
import { useFeaturesConfig } from "../../../app/config";
import { useOverlayNavigation } from "../navigation";
import { ConfirmDialog, NotReady, SecretInput, errorMessage, showError } from "../parts";
import { useCached, type SettingsPageProps } from "../settings-tab";

type Provider = "google" | "github";

const METHODS = [
  { id: "google", title: "Google" },
  { id: "credential", title: "Email and password" },
  { id: "github", title: "GitHub" },
] as const;
const titleOf = (id: string | undefined) => METHODS.find((m) => m.id === id)?.title;
/** The name of the method in a sentence. */
export const inSentence = (title: string) => (title === "Email and password" ? "your email and password" : title);

/** The ways to sign in that this server has, and those that the User linked before. */
export function useSignInMethods() {
  const api = useApiClient();
  const { socialProviders } = useFeaturesConfig();
  const userId = useMe().data?.user.id;
  const accounts = useQuery({
    queryKey: ["sign-in-methods", userId],
    queryFn: () => api.listAccounts(),
    enabled: userId !== undefined,
  });
  const methods = METHODS.map((method) => ({
    ...method,
    linked: accounts.data?.find((a) => a.providerId === method.id),
    available: method.id === "credential" || socialProviders.includes(method.id),
  })).filter((m) => m.linked || m.available);
  return { accounts, methods, usable: methods.filter((m) => m.linked && m.available) };
}

/** Starts the sign-in at the provider. The mobile app and the Desktop open the web app, without a session token. */
export function useLinkMethod() {
  const api = useApiClient();
  const config = useFeaturesConfig();
  const { pathname } = useOverlayNavigation();
  const [linking, setLinking] = useState<Provider | null>(null);
  const link = async (provider: Provider) => {
    setLinking(provider);
    try {
      if (config.openWebAccount) await config.openWebAccount();
      else {
        const { url } = await api.linkSocial(provider, `${pathname}?settings=account&show=sign-in`);
        if (!url || !config.openInPlace) throw new Error("");
        // The button waits until the browser leaves the page.
        return config.openInPlace(url);
      }
    } catch (error) {
      toast.error(`Could not link ${titleOf(provider)}`, { description: errorMessage(error) });
    }
    setLinking(null);
  };
  return { link, linking, onWeb: config.openWebAccount !== undefined };
}

/** Why the provider is not linked. The codes are those of Better Auth. */
function linkProblem(code: string | undefined, name: string, email: string) {
  switch (code) {
    case "email_does_not_match":
      return { title: `${name} uses another email`, description: `Sign in with ${email}.` };
    case "account_already_linked_to_different_user":
      return {
        title: `Another Duck Bot account uses this ${name}`,
        description: `Sign in with a different ${name} account.`,
      };
    case "unable_to_link_account":
      return {
        title: `${name} is not linked`,
        description: `Check that you confirmed your email at ${name}, and that you are still logged in.`,
      };
    case "access_denied":
      return { title: `${name} is not linked`, description: "The sign-in was canceled." };
    default:
      return { title: `${name} is not linked`, description: "The sign-in did not finish." };
  }
}

function LinkedIdentity({ account, provider }: { account: { id: string; accountId: string }; provider: Provider }) {
  const api = useApiClient();
  const profile = useQuery({
    queryKey: ["sign-in-identity", provider, account.id],
    queryFn: () => api.accountLabel(account.id, provider),
    staleTime: 300_000,
    retry: false,
  });
  const label =
    profile.data ??
    (profile.isPending
      ? "Loading account…"
      : account.accountId
        ? "Account ID " + account.accountId
        : "Account details unavailable");
  return (
    <Text as="span" className="break-all">
      {label}
    </Text>
  );
}

/** Settings → Account → `Ways to sign in`. The server makes each decision; the page shows its answer. */
export function SignInMethodsPage({ params, open }: Pick<SettingsPageProps, "params" | "open">) {
  const api = useApiClient();
  const config = useFeaturesConfig();
  const me = useMe();
  const email = me.data?.user.email;
  const { accounts, methods, usable } = useSignInMethods();
  const { link, linking, onWeb } = useLinkMethod();
  const gitHubApp = useCached<AppsResponse>(queryKeys.apps)?.connections.some(
    (c) => c.toolkit === "github" && c.status === "connected",
  );
  const [saving, setSaving] = useState(false);
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [selected, select] = useState<{ id: string; title: string; description: string } | null>(null);
  const [unlinking, setUnlinking] = useState(false);
  const [unlinkError, setUnlinkError] = useState<string | null>(null);
  const editing = params["edit"] === "password";

  // The provider sent the browser back without a link. The address keeps the reason only until the Toast shows it.
  const failed = params["linkFailed"];
  const showProblem = useEffectEvent(() => {
    const provider = METHODS.find((m) => m.id === failed && m.id !== "credential")?.id as Provider | undefined;
    const { title, description } = linkProblem(params["error"], titleOf(provider) ?? "This account", email!);
    toast.error(title, {
      id: "link-failed",
      description,
      duration: Infinity,
      ...(provider ? { action: { label: "Try again", onClick: () => void link(provider) } } : {}),
    });
    open({ show: "sign-in" }, { replace: true });
  });
  const ready = failed !== undefined && email !== undefined;
  useEffect(() => {
    if (ready) showProblem();
  }, [ready]);

  if (!accounts.data || email === undefined) return <NotReady queries={[me, accounts]} rows={3} />;

  const edit = (on: boolean) => {
    setPasswordError(null);
    open({ show: "sign-in", ...(on ? { edit: "password" } : {}) }, { replace: true });
  };
  const savePassword = async (value: string) => {
    setSaving(true);
    setPasswordError(null);
    try {
      await api.setPassword(value);
      await accounts.refetch();
      edit(false);
    } catch (error) {
      setPasswordError(errorMessage(error));
    } finally {
      setSaving(false);
    }
  };
  const unlink = async () => {
    if (!selected || unlinking) return;
    setUnlinking(true);
    setUnlinkError(null);
    try {
      await api.unlinkAccount(selected.id);
      await accounts.refetch();
      select(null);
    } catch (error) {
      const status = error instanceof ApiError ? error.status : null;
      if (status === 403) setUnlinkError("Log out and sign in again. Then unlink it.");
      else if (status === 400) {
        // Another device removed this method, or the other ones.
        const { data } = await accounts.refetch();
        if (data && !data.some((a) => a.id === selected.id)) select(null);
        else setUnlinkError("Keep at least one way to sign in.");
      } else setUnlinkError(errorMessage(error));
    } finally {
      setUnlinking(false);
    }
  };

  return (
    <Box className="flex flex-col gap-3">
      <ListSection
        items={methods.map(({ id, title, linked, available }) => {
          const others = usable.filter((m) => m.id !== id).map((m) => inSentence(m.title));
          let actions;
          if (linked)
            actions = others.length ? (
              <DropdownMenu>
                <DropdownMenuTrigger
                  render={
                    <Button variant="ghost" size="icon-sm" aria-label={`${title} options`}>
                      <Icon as={Ellipsis} />
                    </Button>
                  }
                />
                <DropdownMenuContent align="end">
                  <DropdownMenuItem
                    onSelect={() => {
                      setUnlinkError(null);
                      const stays = id === "github" && gitHubApp ? " GitHub stays connected in Apps." : "";
                      select({
                        id: linked.id,
                        title,
                        description: `You can still sign in with ${others.join(" or ")}.${stays}`,
                      });
                    }}
                  >
                    Unlink
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            ) : undefined;
          else if (id === "credential")
            actions = (
              <Button
                variant="outline"
                size="sm"
                disabled={saving}
                onClick={() => (config.openWebAccount ? config.openWebAccount().catch(showError) : edit(!editing))}
              >
                {onWeb ? "Set on web" : editing ? "Cancel" : "Set password"}
              </Button>
            );
          else
            actions = (
              <Button
                variant="outline"
                size="sm"
                aria-label={`${onWeb ? "Link on web" : "Link"} · ${title}`}
                disabled={linking !== null}
                loading={linking === id}
                loadingLabel="Opening…"
                onClick={() => void link(id)}
              >
                {onWeb ? "Link on web" : "Link"}
              </Button>
            );
          return {
            id,
            title,
            description: !linked ? (
              "Not linked"
            ) : id === "credential" ? (
              <Text as="span" className="break-all">
                {email}
              </Text>
            ) : (
              <LinkedIdentity account={linked} provider={id} />
            ),
            media: id === "credential" ? <Icon as={Mail} className="size-4" /> : <AppLogo app={id} />,
            value: linked && !available ? "Unavailable" : undefined,
            actions,
          };
        })}
      />
      {editing && !onWeb && !methods.some((m) => m.id === "credential" && m.linked) ? (
        <SecretInput
          label="New password"
          placeholder="New password (8–128 characters)"
          pending={saving}
          error={passwordError}
          autoFocus
          onSubmit={(value) => void savePassword(value)}
        />
      ) : null}
      <Text className="text-sm text-muted-foreground">{`Every way must use ${email}. Keep at least one.`}</Text>
      {selected ? (
        <ConfirmDialog
          open
          onOpenChange={(o) => (o || unlinking ? undefined : select(null))}
          title={`Unlink ${selected.title}?`}
          description={selected.description}
          confirmLabel="Unlink"
          pendingLabel="Unlinking…"
          pending={unlinking}
          error={unlinkError}
          onConfirm={() => void unlink()}
        />
      ) : null}
    </Box>
  );
}

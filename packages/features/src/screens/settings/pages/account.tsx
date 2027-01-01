import { useAgents, useDevices, useMe } from "@duckbot/data";
import {
  Alert,
  AlertDescription,
  AlertTitle,
  AppLogo,
  Avatar,
  AvatarFallback,
  AvatarImage,
  Box,
  Button,
  Icon,
  ListSection,
  PLATFORM,
  Skeleton,
  Text,
} from "@duckbot/ui";
import {
  Download,
  KeyRound,
  LogOut,
  Mail,
  Monitor,
  Pencil,
  RefreshCw,
  Terminal,
  Trash2,
  TriangleAlert,
} from "lucide-react";
import { useAccountPictureUrl } from "../../../app/account-picture";
import { useFeaturesConfig } from "../../../app/config";
import { initials } from "../../../app/initials";
import { useConfirmIdentity } from "../confirm-identity";
import { APPS, SOME_APP } from "../device-apps";
import { RetryButton, failedToLoad, showError } from "../parts";
import type { SettingsPageProps } from "../settings-tab";
import { useLogOut } from "../unsaved";
import { DataDownloadDialog } from "./data-download";
import { DeleteAccountDialog } from "./delete-account";
import { EmailSection } from "./email";
import { NameAndPictureDialog } from "./name-and-picture";
import { useLinkMethod } from "./sign-in-methods";
import { inSentence, useSignInMethods } from "./use-sign-in-methods";

/** Account does not load: nothing here is certain, but the User can still log out. */
function LoadFailed({ onRetry }: { onRetry: () => unknown }) {
  return (
    <ListSection
      items={[
        {
          id: "failed",
          media: (PLATFORM as string) === "web" ? <Icon as={RefreshCw} className="size-4" /> : null,
          title: "Couldn't load your account",
          description: "Check your connection.",
          actions: <RetryButton onRetry={onRetry} />,
        },
      ]}
    />
  );
}

/** The User has only one way to sign in. Hidden when Duck Bot has no second one to offer. */
function SecondMethodNotice({ open }: Pick<SettingsPageProps, "open">) {
  const { openWebAccount } = useFeaturesConfig();
  const { accounts, methods, usable } = useSignInMethods();
  const confirm = useConfirmIdentity({ page: "settings=account&show=sign-in" });
  const { link, linking, onWeb } = useLinkMethod(confirm);
  const setPassword = () => confirm.check("password", () => open({ show: "sign-in", edit: "password" }));
  const only = usable[0];
  if (!accounts.data || !only || usable.length > 1) return null;
  const provider = methods.find((m) => !m.linked && m.id !== "credential");
  let action;
  if (only.id !== "credential")
    action = (
      <Button
        variant="outline"
        size="sm"
        loading={confirm.checking !== null}
        loadingLabel="Opening…"
        onClick={() => void (openWebAccount ? openWebAccount().catch(showError) : setPassword())}
      >
        {onWeb ? "Set password on web" : "Set password"}
      </Button>
    );
  else if (provider && provider.id !== "credential") {
    const { id, title } = provider;
    action = (
      <Button
        variant="outline"
        size="sm"
        loading={linking !== null}
        loadingLabel="Opening…"
        onClick={() => void link(id)}
      >
        {onWeb ? "Link on web" : `Link ${title}`}
      </Button>
    );
  } else return null;
  return (
    <Alert variant="warning">
      <Icon as={TriangleAlert} />
      <AlertTitle>Add a second way to sign in</AlertTitle>
      <AlertDescription>{`You only use ${inSentence(only.title)} now.`}</AlertDescription>
      <Box className="col-start-2 mt-2 flex flex-row">{action}</Box>
      {confirm.dialog}
    </Alert>
  );
}

/** `Google, email and password`, or `Google only`. */
function methodNames(titles: string[]): string {
  if (titles.length === 1) return `${titles[0]} only`;
  return titles.map((t, i) => (i > 0 && t === "Email and password" ? "email and password" : t)).join(", ");
}

export function AccountPage({ params, open, onSignedOut }: Pick<SettingsPageProps, "params" | "open" | "onSignedOut">) {
  const me = useMe();
  const { accounts, methods } = useSignInMethods();
  const agents = useAgents();
  const devices = useDevices();
  const { logOut, pending: loggingOut, question } = useLogOut(onSignedOut);
  const picture = useAccountPictureUrl();

  const user = me.data?.user;
  const failed = [me, accounts, devices, agents].filter(failedToLoad);
  const retry = <LoadFailed onRetry={() => Promise.all(failed.map((q) => q.refetch()))} />;
  const linked = methods.filter((m) => m.linked);
  const logOutCard = (
    <ListSection
      items={[
        {
          id: "logout",
          media: <Icon as={LogOut} className="size-4" />,
          title: "Log out",
          description: "Only on this device",
          actionLabel: "Log out",
          onSelect: logOut,
          loading: loggingOut,
          loadingLabel: "Logging out…",
        },
      ]}
    />
  );
  // A failed refresh, for example without a network, keeps the page.
  if (failedToLoad(me))
    return (
      <Box className="flex flex-col gap-6">
        {retry}
        {logOutCard}
        {question}
      </Box>
    );

  const rows = [
    {
      id: "sign-in",
      media: <Icon as={KeyRound} className="size-4" />,
      title: "Ways to sign in",
      description: accounts.data ? methodNames(linked.map((m) => m.title)) : "Loading…",
      value: linked.length ? (
        <Box className="flex flex-row items-center gap-2 text-foreground">
          {linked.map(({ id }) =>
            id === "credential" ? <Icon key={id} as={Mail} className="size-4" /> : <AppLogo key={id} app={id} />,
          )}
        </Box>
      ) : null,
      chevron: true,
      onSelect: () => open({ show: "sign-in" }),
    },
    {
      id: "devices",
      media: <Icon as={Monitor} className="size-4" />,
      title: "Where you're logged in",
      description: devices.data ? deviceCount(devices.data.length - 1) : "Loading…",
      value: devices.data?.length ? (
        <Box className="flex flex-row items-center gap-2 text-foreground">
          {devices.data.slice(0, 3).map(({ id, app }) => (
            <Icon key={id} as={(app ? APPS[app] : SOME_APP).icon} className="size-4" />
          ))}
        </Box>
      ) : null,
      chevron: true,
      onSelect: () => open({ show: "devices" }),
    },
    {
      id: "agents",
      media: <Icon as={Terminal} className="size-4" />,
      title: "Agents with access",
      description: agents.data ? agentNames(agents.data) : "Loading…",
      value: agents.data?.length ? String(agents.data.length) : undefined,
      chevron: true,
      onSelect: () => open({ show: "agents" }),
    },
  ].filter((row) => !failedToLoad({ "sign-in": accounts, devices, agents }[row.id]!));

  return (
    <Box className="flex flex-col gap-6">
      <SecondMethodNotice open={open} />
      <Box className="flex flex-col items-center gap-1">
        <Box className="relative mb-2">
          {user ? (
            <Avatar className="size-16">
              {picture ? <AvatarImage src={picture} alt="Your picture" /> : null}
              <AvatarFallback className="text-2xl font-medium text-foreground">
                <Text className="text-2xl font-medium text-foreground">{initials(user.name)}</Text>
              </AvatarFallback>
            </Avatar>
          ) : (
            <Skeleton className="size-16 rounded-full" />
          )}
          <Button
            variant="outline"
            size="icon-xs"
            aria-label="Edit name and picture"
            disabled={!user}
            className="absolute -right-1 -bottom-1 rounded-full"
            onClick={() => open({ edit: "name" })}
          >
            <Icon as={Pencil} />
          </Button>
        </Box>
        {user ? (
          <Text className="max-w-full text-center text-2xl font-semibold break-words">{user.name}</Text>
        ) : (
          <Skeleton className="h-8 w-40" />
        )}
        {user ? (
          <Text className="text-center text-sm break-all text-muted-foreground">{user.email}</Text>
        ) : (
          <Skeleton className="h-5 w-48" />
        )}
      </Box>
      {failed.length > 0 ? retry : null}
      {rows.length > 0 ? <ListSection items={rows} /> : null}
      <EmailSection />
      <ListSection
        items={[
          {
            id: "download",
            media: <Icon as={Download} className="size-4" />,
            title: "Download your data",
            description: "Chats, Memory, Tasks and files",
            chevron: true,
            onSelect: () => open({ data: "download" }),
          },
          me.data?.canDeleteAccount
            ? {
                id: "delete",
                media: <Icon as={Trash2} className="size-4" />,
                title: "Delete account",
                description: "Removes all your Bots and data",
                chevron: true,
                onSelect: () => open({ data: "delete" }),
              }
            : {
                id: "delete",
                title: "Delete account",
                // This server does not have it yet (`ACCOUNT_DELETION`).
                description: "Removes all your Bots and data. Not available yet.",
                actions: (
                  <Button variant="outline" size="sm" disabled>
                    Delete
                  </Button>
                ),
              },
        ]}
      />
      {logOutCard}
      {params["edit"] === "name" && user ? (
        <NameAndPictureDialog
          name={user.name}
          picture={picture}
          hasPicture={!!user.picture}
          onClose={() => open({}, { replace: true })}
        />
      ) : null}
      {params["data"] === "download" ? (
        <DataDownloadDialog
          params={params}
          clear={() => open({ data: "download" }, { replace: true })}
          onClose={() => open({}, { replace: true })}
        />
      ) : null}
      {params["data"] === "delete" && me.data?.canDeleteAccount ? (
        <DeleteAccountDialog
          params={params}
          clear={() => open({ data: "delete" }, { replace: true })}
          onDownload={() => open({ data: "download" }, { replace: true })}
          onClose={() => open({}, { replace: true })}
          onDeleted={onSignedOut}
        />
      ) : null}
      {question}
    </Box>
  );
}

const deviceCount = (others: number) => (others > 0 ? `This device and ${others} more` : "Only this device");
const agentNames = (agents: ReadonlyArray<{ name: string }>) => agents.map((a) => a.name).join(", ") || "None";

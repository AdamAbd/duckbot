import { useRenameAppAccount } from "@duckbot/data";
import {
  MAX_APP_ACCOUNTS,
  allAppAccounts,
  appAccountLabel,
  appAccounts,
  isAppAccount,
  type AppAccount,
  type AppConnection,
} from "@duckbot/domain";
import {
  ActionDialog,
  Box,
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  Field,
  FieldError,
  FieldLabel,
  Icon,
  Input,
  ListSection,
  PLATFORM,
  useIsMobile,
  Text,
  type ListSectionItem,
} from "@duckbot/ui";
import { Ellipsis, Plus, Pencil, X } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { relativeDay } from "../catalog";
import { errorMessage, submitOnEnter } from "../parts";
import { ConnectButton, LINK_TTL_MS, connectionProblem, type ConnectFlow } from "./app-connect";
import type { DisconnectAccount } from "./disconnect-account";

/** `Name this account` after a sign-in (Figma G82), and `Rename`. */
export function NameDialog({
  app,
  account,
  isNew,
  onClose,
}: {
  app: AppConnection;
  account: AppAccount;
  isNew: boolean;
  onClose: () => void;
}) {
  const rename = useRenameAppAccount(app.toolkit);
  const [draft, setDraft] = useState(account.name ?? "");
  const name = draft.trim();
  const save = () => {
    // Without a name, a renamed account shows its address again.
    if (rename.isPending || (isNew && !name)) return;
    rename.mutate({ account: account.id, name: name || null }, { onSuccess: onClose });
  };
  return (
    <ActionDialog
      wide={(PLATFORM as string) !== "native"}
      open
      onOpenChange={(open) => (open ? undefined : onClose())}
      title={isNew ? "Name this account" : "Rename account"}
      description={isNew ? `${account.identity ?? `Your ${app.name} account`} is connected.` : undefined}
      primaryAction={{
        label: "Save",
        disabled: isNew && !name,
        loading: rename.isPending,
        loadingLabel: "Saving…",
        onAction: save,
      }}
      {...(isNew ? { secondaryAction: { label: "Skip", disabled: rename.isPending, onAction: onClose } } : {})}
    >
      <Field>
        <FieldLabel htmlFor="account-name">Name</FieldLabel>
        <Input
          id="account-name"
          className={(PLATFORM as string) === "native" ? undefined : "text-sm!"}
          value={draft}
          maxLength={40}
          placeholder={isNew ? "For example Work" : (account.identity ?? "")}
          aria-invalid={rename.error ? true : undefined}
          aria-describedby={rename.error ? "account-name-error" : undefined}
          onChange={(e: { target: { value: string } }) => setDraft(e.target.value)}
          {...submitOnEnter(save)}
        />
        {rename.error ? <FieldError id="account-name-error">{errorMessage(rename.error)}</FieldError> : null}
      </Field>
    </ActionDialog>
  );
}

/**
 * The Composio account that connected while this page is open. An old one from another device does not ask for a name.
 * The page of an MCP App knows itself when its sign-in ends.
 */
function useNewAccount(app: AppConnection | undefined, loaded: boolean) {
  const [asked, setAsked] = useState<string | null>(null);
  const known = useRef<Set<string> | null>(null);
  useEffect(() => {
    if (!loaded) return;
    const accounts = app ? appAccounts(app) : [];
    const before = known.current;
    known.current = new Set(accounts.map((a) => a.id));
    const added = accounts.find(
      (a) =>
        a.id &&
        !a.server &&
        !before?.has(a.id) &&
        a.name === null &&
        Date.now() - Date.parse(a.connectedAt ?? "") < LINK_TTL_MS,
    );
    if (before && added) setAsked(added.id);
  }, [app, loaded]);
  return { account: app && allAppAccounts(app).find((a) => a.id === asked), close: () => setAsked(null) };
}

/** What the list needs for the accounts through the MCP server of the App (#238). */
export interface McpAccounts {
  /** What is wrong with this server, or null. */
  problem: (server: string) => string | null;
  /** The button of a row, for example `Sign in`. `label`: the account, when the App has more than one. */
  action: (server: string, label: string | null) => ReactNode;
  /** More items for the menu of a row. */
  menu: (server: string) => { label: string; onSelect: () => void }[];
  /** Null: this App cannot have another account. */
  add: { busy: boolean; start: () => void } | null;
}

/** The accounts of one App, through Composio and MCP together (Figma G81, G85). */
export function AppAccounts({
  legend,
  toolkit,
  name,
  app,
  flow,
  disconnect,
  mcp,
}: {
  legend: string;
  toolkit: string;
  name: string;
  app: AppConnection | undefined;
  flow: ConnectFlow;
  disconnect: DisconnectAccount;
  /** For an App that connects through its MCP server. `Add account` then uses this path. */
  mcp?: McpAccounts;
}) {
  const narrow = useIsMobile();
  const [selected, setSelected] = useState<string | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  const added = useNewAccount(app, flow.loaded);
  if (!app) return null;
  const accounts = appAccounts(app);
  // Only the first sign-in shows before its end. `Add account` starts the other ones again.
  const shown = accounts.length > 0 ? accounts : allAppAccounts(app).slice(0, 1);
  const count = accounts.length;
  const signInName = mcp ? `${name} through Composio` : name;
  const isFull = count >= MAX_APP_ACCOUNTS;
  const several = accounts.length > 1;
  const row = (account: AppAccount): ListSectionItem => {
    const label = appAccountLabel(account, name);
    const { server } = account;
    const problem = mcp && server ? mcp.problem(server) : connectionProblem(account);
    const connected = mcp && server ? problem === null : account.status === "connected";
    const address = account.name === null ? null : account.identity;
    // On the page of an MCP App, only the other path says its source.
    const source = mcp && !server ? "Composio · " : "";
    return {
      id: account.id || "account",
      title: label,
      description: connected ? (
        source + (address ?? (account.connectedAt ? `Connected ${relativeDay(account.connectedAt)}` : "Connected"))
      ) : (
        <Text as="span" className="text-destructive">
          {source + (address ? `${address} · ${problem}` : problem)}
        </Text>
      ),
      actions: (
        <Box className="flex flex-row items-center gap-1">
          {mcp && server ? (
            mcp.action(server, several ? label : null)
          ) : connected ? null : (
            <ConnectButton
              label="Sign in"
              name={several ? `${signInName} as ${label}` : signInName}
              toolkit={toolkit}
              flow={flow}
              {...(account.id && isAppAccount(account) ? { input: { account: account.id } } : {})}
            />
          )}
          {account.id && isAppAccount(account) ? (
            narrow || (PLATFORM as string) === "native" ? (
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label={`${label} options`}
                loading={disconnect.loading === account.id}
                onClick={() => setSelected(account.id)}
              >
                <Icon as={Ellipsis} />
              </Button>
            ) : (
              <DropdownMenu>
                <DropdownMenuTrigger
                  render={
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      aria-label={`${label} options`}
                      loading={disconnect.loading === account.id}
                    >
                      <Icon as={Ellipsis} />
                    </Button>
                  }
                />
                <DropdownMenuContent
                  align="end"
                  className="w-[200px] [&_[role=menuitem]]:h-9 [&_[role=menuitem]]:gap-2 [&_[role=menuitem]]:px-3"
                >
                  <DropdownMenuItem onSelect={() => setRenaming(account.id)}>
                    <Icon as={Pencil} />
                    Rename
                  </DropdownMenuItem>
                  {mcp && server
                    ? mcp.menu(server).map((item) => (
                        <DropdownMenuItem key={item.label} onSelect={item.onSelect}>
                          {item.label}
                        </DropdownMenuItem>
                      ))
                    : null}
                  <DropdownMenuItem variant="destructive" onSelect={() => disconnect.ask(app, account)}>
                    <Icon as={X} />
                    Disconnect
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            )
          ) : null}
        </Box>
      ),
    };
  };
  const composio = {
    busy: flow.isBusy(toolkit, { add: true }),
    start: () => (flow.connecting ? undefined : flow.connect(toolkit, { add: true })),
  };
  const add = mcp ? mcp.add : composio;
  // An account without an ID is from a server that has no second account.
  const canAdd = !isFull && accounts.length > 0 && accounts.every((a) => a.id);
  const current = accounts.find((a) => a.id === selected);
  const renamed = accounts.find((a) => a.id === renaming);
  return (
    <Box className="flex flex-col gap-1.5">
      <ListSection
        legend={legend}
        action={
          count > 0 ? <Text className="text-sm text-muted-foreground">{`${count} of ${MAX_APP_ACCOUNTS}`}</Text> : null
        }
        items={[
          ...shown.map(row),
          ...(canAdd && add
            ? [
                {
                  id: "add",
                  media: <Icon as={Plus} className="size-4" />,
                  title: "Add account",
                  ...(add.busy ? { value: "Waiting…" } : { onSelect: add.start }),
                },
              ]
            : []),
        ]}
      />
      {isFull ? (
        <Text className="text-sm text-muted-foreground">{`You have ${MAX_APP_ACCOUNTS} accounts, the most for one App. Disconnect one to add another.`}</Text>
      ) : null}
      {several && (PLATFORM as string) === "native" ? (
        <Text className="text-sm text-muted-foreground">A new account is off until you turn it on for a Bot.</Text>
      ) : null}
      {current ? (
        <ActionDialog
          open
          onOpenChange={(open) => {
            if (!open) setSelected(null);
          }}
          title={appAccountLabel(current, name)}
          description={current.name ? (current.identity ?? undefined) : undefined}
        >
          <ListSection
            items={[
              {
                id: "rename",
                title: "Rename",
                media: <Icon as={Pencil} className="size-4" />,
                chevron: true,
                onSelect: () => {
                  setSelected(null);
                  setRenaming(current.id);
                },
              },
              ...(mcp && current.server
                ? mcp.menu(current.server).map((item) => ({
                    id: item.label,
                    title: item.label,
                    chevron: true,
                    onSelect: () => {
                      setSelected(null);
                      item.onSelect();
                    },
                  }))
                : []),
              {
                id: "disconnect",
                title: <Text className="text-destructive">Disconnect</Text>,
                media: <Icon as={X} className="size-4 text-destructive" />,
                chevron: true,
                actionLabel: "Disconnect",
                onSelect: () => {
                  setSelected(null);
                  disconnect.ask(app, current);
                },
              },
            ]}
          />
        </ActionDialog>
      ) : null}
      {renamed ? <NameDialog app={app} account={renamed} isNew={false} onClose={() => setRenaming(null)} /> : null}
      {added.account ? <NameDialog app={app} account={added.account} isNew onClose={added.close} /> : null}
    </Box>
  );
}

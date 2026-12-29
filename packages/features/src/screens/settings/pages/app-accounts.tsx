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
  Text,
  type ListSectionItem,
} from "@duckbot/ui";
import { Ellipsis, Plus } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { relativeDay } from "../catalog";
import { errorMessage, submitOnEnter } from "../parts";
import { ConnectButton, LINK_TTL_MS, connectionProblem, type ConnectFlow } from "./app-connect";
import type { DisconnectAccount } from "./disconnect-account";

/** `Name this account` after a sign-in (Figma G82), and `Rename`. */
function NameDialog({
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

/** The account that connected while this page is open. An old one from another device does not ask for a name. */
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
        a.id && !before?.has(a.id) && a.name === null && Date.now() - Date.parse(a.connectedAt ?? "") < LINK_TTL_MS,
    );
    if (before && added) setAsked(added.id);
  }, [app, loaded]);
  return { account: app && allAppAccounts(app).find((a) => a.id === asked), close: () => setAsked(null) };
}

/** The accounts of one App through Composio (Figma G81, G85). */
export function AppAccounts({
  legend,
  toolkit,
  name,
  app,
  others = 0,
  flow,
  disconnect,
  signInName = name,
  action,
  empty,
}: {
  legend: string;
  toolkit: string;
  name: string;
  app: AppConnection | undefined;
  /** Accounts on the other connection path. The limit counts them too. */
  others?: number;
  flow: ConnectFlow;
  disconnect: DisconnectAccount;
  /** The name of the App in the label of `Sign in`. */
  signInName?: string;
  action?: ReactNode;
  /** The row before the first sign-in starts. */
  empty?: ListSectionItem;
}) {
  const [renaming, setRenaming] = useState<string | null>(null);
  const added = useNewAccount(app, flow.loaded);
  if (!app) return empty ? <ListSection legend={legend} items={[empty]} /> : null;
  const accounts = appAccounts(app);
  // Only the first sign-in shows before its end. `Add account` starts the other ones again.
  const shown = accounts.length > 0 ? accounts : allAppAccounts(app).slice(0, 1);
  const count = accounts.length + others;
  const isFull = count >= MAX_APP_ACCOUNTS;
  const several = accounts.length > 1;
  const row = (account: AppAccount): ListSectionItem => {
    const label = appAccountLabel(account, name);
    const connected = account.status === "connected";
    const problem = connectionProblem(account);
    const address = account.name === null ? null : account.identity;
    return {
      id: account.id || "account",
      title: label,
      description: connected ? (
        (address ?? (account.connectedAt ? `Connected ${relativeDay(account.connectedAt)}` : "Connected"))
      ) : (
        <Text as="span" className="text-destructive">
          {address ? `${address} · ${problem}` : problem}
        </Text>
      ),
      actions: (
        <Box className="flex flex-row items-center gap-1">
          {connected ? null : (
            <ConnectButton
              label="Sign in"
              name={several ? `${signInName} as ${label}` : signInName}
              toolkit={toolkit}
              flow={flow}
              {...(account.id && isAppAccount(account) ? { input: { account: account.id } } : {})}
            />
          )}
          {account.id && isAppAccount(account) ? (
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
              <DropdownMenuContent align="end">
                <DropdownMenuItem onSelect={() => setRenaming(account.id)}>Rename</DropdownMenuItem>
                <DropdownMenuItem variant="destructive" onSelect={() => disconnect.ask(app, account)}>
                  Disconnect
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          ) : null}
        </Box>
      ),
    };
  };
  const adding = flow.isBusy(toolkit, { add: true });
  // An account without an ID is from a server that has no second account.
  const canAdd = !isFull && accounts.length > 0 && accounts.every((a) => a.id);
  const renamed = accounts.find((a) => a.id === renaming);
  return (
    <Box className="flex flex-col gap-1.5">
      <ListSection
        legend={legend}
        action={
          <Box className="flex flex-row items-center gap-2">
            {count > 0 ? (
              <Text className="text-sm text-muted-foreground">{`${count} of ${MAX_APP_ACCOUNTS}`}</Text>
            ) : null}
            {action}
          </Box>
        }
        items={[
          ...shown.map(row),
          ...(canAdd
            ? [
                {
                  id: "add",
                  media: <Icon as={Plus} className="size-4" />,
                  title: "Add account",
                  ...(adding
                    ? { value: "Waiting…" }
                    : { onSelect: () => (flow.connecting ? undefined : flow.connect(toolkit, { add: true })) }),
                },
              ]
            : []),
        ]}
      />
      {isFull ? (
        <Text className="text-sm text-muted-foreground">{`You have ${MAX_APP_ACCOUNTS} accounts, the most for one App. Disconnect one to add another.`}</Text>
      ) : null}
      {several ? (
        <Text className="text-sm text-muted-foreground">A new account is off until you turn it on for a Bot.</Text>
      ) : null}
      {renamed ? <NameDialog app={app} account={renamed} isNew={false} onClose={() => setRenaming(null)} /> : null}
      {added.account ? <NameDialog app={app} account={added.account} isNew onClose={added.close} /> : null}
    </Box>
  );
}

import { ApiError, useDisconnectAppAccount } from "@duckbot/data";
import { appAccountLabel, appAccounts, type AccountPause, type AppAccount, type AppConnection } from "@duckbot/domain";
import { ActionDialog, Icon, ListSection, PLATFORM } from "@duckbot/ui";
import { Clock } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { listNames } from "../../list-names";
import { errorMessage, showError } from "../parts";

interface Asked {
  app: AppConnection;
  account: AppAccount;
  pauses: AccountPause[];
}

/** One more sentence about this account. */
type MoreText = (app: AppConnection, account: AppAccount) => string | null;

/** What the Bots lose, and which account stays. An account that expired is not connected. */
function lossText({ app, account }: Asked, more?: MoreText) {
  const others = appAccounts(app).filter((a) => a.id !== account.id);
  const names = (list: AppAccount[]) => listNames(list.map((a) => appAccountLabel(a, app.name)));
  const works = others.filter((a) => a.status === "connected");
  const expired = others.filter((a) => a.status !== "connected");
  const verb = (list: AppAccount[], one: string, more: string) => (list.length === 1 ? one : more);
  return [
    `Your Bots lose ${account.identity ?? appAccountLabel(account, app.name)}.`,
    ...(works.length > 0 ? [`${names(works)} ${verb(works, "stays", "stay")} connected.`] : []),
    ...(expired.length > 0 ? [`${names(expired)} still ${verb(expired, "needs", "need")} a sign-in.`] : []),
    ...(others.length === 0 ? [`They can't use ${app.name} until you connect it again.`] : []),
    more?.(app, account) ?? [],
  ]
    .flat()
    .join(" ");
}

/**
 * `Disconnect` of one account (Figma G84). The list of what pauses loads before the dialog opens, so no button moves
 * under the pointer.
 */
export function useDisconnectAccount({ more, onDone }: { more?: MoreText; onDone?: () => void } = {}) {
  const { pauses, disconnect } = useDisconnectAppAccount();
  const [loading, setLoading] = useState<string | null>(null);
  const [asked, setAsked] = useState<Asked | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  /** A second click in the same moment does nothing. */
  const busy = useRef(false);
  const onPage = useRef(true);
  useEffect(() => {
    onPage.current = true;
    return () => {
      onPage.current = false;
    };
  }, []);
  const load = async (app: AppConnection, account: AppAccount) =>
    (await pauses.mutateAsync({ toolkit: app.toolkit, account: account.id })).pauses;

  const ask = async (app: AppConnection, account: AppAccount) => {
    if (busy.current) return;
    busy.current = true;
    setLoading(account.id);
    try {
      const found = await load(app, account);
      setError(null);
      setAsked({ app, account, pauses: found });
    } catch (e) {
      if (onPage.current) showError(e);
    } finally {
      busy.current = false;
      setLoading(null);
    }
  };
  const confirm = async () => {
    if (!asked || busy.current) return;
    busy.current = true;
    setPending(true);
    const { app, account } = asked;
    try {
      await disconnect.mutateAsync({ toolkit: app.toolkit, account: account.id, pauses: asked.pauses });
      setAsked(null);
      onDone?.();
    } catch (e) {
      let shown: unknown = e;
      // Another Routine needs the account now. The new list and the error show at the same time.
      if (e instanceof ApiError && e.status === 409)
        await load(app, account).then(
          (now) => setAsked({ app, account, pauses: now }),
          (failed: unknown) => (shown = failed),
        );
      setError(errorMessage(shown));
    } finally {
      busy.current = false;
      setPending(false);
    }
  };

  return {
    ask: (app: AppConnection, account: AppAccount) => void ask(app, account),
    /** The ID of the account whose list loads. */
    loading,
    dialog: asked ? (
      <ActionDialog
        wide={(PLATFORM as string) !== "native"}
        open
        danger
        onOpenChange={(open) => (open ? undefined : setAsked(null))}
        title={`Disconnect ${appAccountLabel(asked.account, asked.app.name)}?`}
        description={lossText(asked, more)}
        error={error}
        primaryAction={{
          label: "Disconnect",
          loading: pending,
          loadingLabel: "Disconnecting…",
          onAction: () => void confirm(),
        }}
      >
        {asked.pauses.length > 0 ? (
          <ListSection
            items={asked.pauses.map(({ kind, id, title }) => ({
              id,
              media: <Icon as={Clock} className="size-4" />,
              title,
              description: kind === "routine" ? "This Routine pauses" : "This Trigger pauses",
            }))}
          />
        ) : null}
      </ActionDialog>
    ) : null,
  };
}
export type DisconnectAccount = ReturnType<typeof useDisconnectAccount>;

/** The one account of an App, or null. A server from before #230 gives it no ID, so only the App can go. */
export function onlyAccount(app: AppConnection): AppAccount | null {
  const [account, ...others] = appAccounts(app);
  return account?.id && others.length === 0 ? account : null;
}

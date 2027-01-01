import { ApiError, CONFIRM_SIGN_IN, useApiClient } from "@duckbot/data";
import { ActionDialog, toast, type DialogAction } from "@duckbot/ui";
import { useEffect, useEffectEvent, useRef, useState, type ReactNode } from "react";
import { useFeaturesConfig } from "../../app/config";
import { useOverlayNavigation } from "./navigation";
import { titleOf, useSignInMethods, type Provider } from "./pages/use-sign-in-methods";
import { MaskedField, errorMessage, showError, useMaskedValue } from "./parts";
import type { SettingsParams } from "./settings-tab";

/** The action that continues after the return from the provider. It never has a password. */
const STORAGE_KEY = "duckbot.confirmIdentity";
/** As long as the state of the sign-in on the server. */
const MAX_AGE_MS = 10 * 60_000;

export interface ConfirmIdentity {
  /**
   * Runs a sensitive action. If the server refuses the old sign-in, the User confirms and the action runs again.
   * `action` is its name for `resume`. False: the User canceled. All other errors go to the caller.
   */
  run: (action: string, work: () => Promise<unknown>) => Promise<boolean>;
  /** Asks the server first, and the User if necessary. Then it opens a form or a question. One at a time. */
  check: (action: string, show: () => void) => Promise<void>;
  /** The action that waits for the answer of the server in `check`. */
  checking: string | null;
  asking: boolean;
  /** Render it one time, and inside another open dialog if there is one. */
  dialog: ReactNode;
}

/**
 * `Confirm it's you`, for each action that the server protects with `withRecentUser`. The server decides, so the
 * client keeps no time of the sign-in. After a linked method, the browser opens `page` again, and `resume` continues.
 * That page must read the parameters `confirmed`, `confirmFailed` and `error` (`tabs.tsx`).
 */
export function useConfirmIdentity({
  page,
  params = {},
  ready = false,
  clear,
  resume,
}: {
  /** The parameters of the address, for example `settings=account&show=sign-in`. */
  page: string;
  params?: SettingsParams;
  /** The page has the data that `resume` needs. */
  ready?: boolean;
  /** Removes the parameters of the return from the address. */
  clear?: () => void;
  resume?: (action: string) => void;
}): ConfirmIdentity {
  const api = useApiClient();
  const { storage } = useFeaturesConfig();
  const [checking, setChecking] = useState<string | null>(null);
  const [pending, setPending] = useState<{ action: string; answer: (confirmed: boolean) => void } | null>(null);

  const failed = params["confirmFailed"];
  const returned = ready && (failed !== undefined || params["confirmed"] !== undefined);
  const finish = useEffectEvent(() => {
    // An address that somebody else made has no saved action, so it does nothing.
    const action = takeAction(storage.get(STORAGE_KEY));
    storage.set(STORAGE_KEY, "");
    clear?.();
    if (!action) return;
    if (failed === undefined) return resume?.(action);
    const name = titleOf(failed);
    toast.error("Could not confirm it's you", {
      id: "confirm-failed",
      description:
        params["error"] === "access_denied"
          ? "The sign-in was canceled."
          : !name
            ? "The sign-in did not finish."
            : params["error"] === "email_does_not_match"
              ? // Also the linked account, if its email changed. A new sign-in works then.
                `Use the ${name} account that you linked to Duck Bot. If its email changed, log out and sign in again.`
              : `Use the ${name} account that you linked to Duck Bot.`,
      duration: Infinity,
      action: { label: "Try again", onClick: () => resume?.(action) },
    });
  });
  useEffect(() => {
    if (returned) finish();
  }, [returned]);

  const run: ConfirmIdentity["run"] = async (action, work) => {
    for (;;) {
      try {
        await work();
        return true;
      } catch (error) {
        if (!(error instanceof ApiError) || error.details.reason !== CONFIRM_SIGN_IN) throw error;
      }
      const confirmed = await new Promise<boolean>((answer) => setPending({ action, answer }));
      setPending(null);
      if (!confirmed) return false;
    }
  };
  const check: ConfirmIdentity["check"] = async (action, show) => {
    if (checking) return;
    setChecking(action);
    try {
      if (await run(action, () => api.checkSignIn())) show();
    } catch (error) {
      showError(error);
    }
    setChecking(null);
  };
  return {
    run,
    check,
    checking: pending ? null : checking,
    asking: pending !== null,
    dialog: pending ? <ConfirmIdentityDialog page={page} action={pending.action} onAnswer={pending.answer} /> : null,
  };
}

function takeAction(saved: string | null): string | null {
  try {
    const { action, at } = JSON.parse(saved ?? "null") as { action: string; at: number };
    return Date.now() - at < MAX_AGE_MS ? action : null;
  } catch {
    return null;
  }
}

function ConfirmIdentityDialog({
  page,
  action,
  onAnswer,
}: {
  page: string;
  action: string;
  onAnswer: (confirmed: boolean) => void;
}) {
  const api = useApiClient();
  const { openWebAccount, openInPlace, storage } = useFeaturesConfig();
  const { pathname } = useOverlayNavigation();
  const { accounts, usable } = useSignInMethods();
  const password = useMaskedValue();
  const [waiting, setWaiting] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const hasPassword = usable.some((m) => m.id === "credential");
  // The User can cancel while the server prepares the address of the provider.
  const open = useRef(true);
  useEffect(() => {
    open.current = true;
    return () => {
      open.current = false;
    };
  }, []);

  const attempt = async (name: string, work: () => Promise<unknown>) => {
    if (waiting) return;
    setWaiting(name);
    setError(null);
    try {
      await work();
    } catch (problem) {
      setError(errorMessage(problem));
      setWaiting(null);
    }
  };
  const submit = () => {
    if (!password.typed) return;
    void attempt("password", async () => {
      await api.confirmPassword(password.read());
      onAnswer(true);
    });
  };
  const leave = (provider: Provider) =>
    attempt(provider, async () => {
      const { url } = await api.confirmProvider(provider, `${pathname}?${page}`);
      if (!open.current) return;
      if (!openInPlace) throw new Error("");
      storage.set(STORAGE_KEY, JSON.stringify({ action, at: Date.now() }));
      // The button waits until the browser leaves the page.
      openInPlace(url);
    });

  const providers: DialogAction[] = openWebAccount
    ? []
    : usable.flatMap(({ id, title }) =>
        id === "credential"
          ? []
          : [
              {
                label: `Use ${title}`,
                disabled: waiting !== null && waiting !== id,
                loading: waiting === id,
                loadingLabel: "Opening…",
                onAction: () => void leave(id),
              },
            ],
      );
  // The sign-in at a provider needs the browser. The confirmation there is for the web app, so the User continues there.
  if (openWebAccount && !hasPassword && usable.length > 0)
    providers.push({
      label: "Continue on web",
      loading: waiting === "web",
      loadingLabel: "Opening…",
      onAction: () =>
        void attempt("web", async () => {
          await openWebAccount();
          onAnswer(false);
        }),
    });
  const main: DialogAction | undefined = hasPassword
    ? {
        label: "Continue",
        disabled: !password.typed || (waiting !== null && waiting !== "password"),
        loading: waiting === "password",
        loadingLabel: "Checking…",
        onAction: submit,
      }
    : providers.shift();
  // On a phone, the dialog has no other button to close it.
  const second = main ? providers[0] : { label: "Close", onAction: () => onAnswer(false) };
  const stuck = accounts.data !== undefined && usable.length === 0;

  return (
    <ActionDialog
      wide
      open
      onOpenChange={(open) => (open ? undefined : onAnswer(false))}
      title="Confirm it's you"
      description={
        stuck
          ? "This server does not have your way to sign in now, so you cannot do this. You stay logged in."
          : "You signed in more than a day ago. Do it again to continue."
      }
      error={hasPassword ? null : error}
      primaryAction={main}
      {...(second ? { secondaryAction: second } : {})}
    >
      {hasPassword ? (
        <MaskedField
          id="confirm-password"
          label="Password"
          placeholder="Your password"
          autoComplete="current-password"
          masked={password}
          autoFocus
          error={error}
          onEnter={submit}
        />
      ) : null}
    </ActionDialog>
  );
}

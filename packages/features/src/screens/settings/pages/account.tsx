import { useQuery } from "@tanstack/react-query";
import { useFeaturesConfig } from "../../../app/config";
import { useOverlayNavigation } from "../navigation";
import { useApiClient, useMe, usePlatform, useSignOut, useUpdateMe } from "@duckbot/data";
import { ThemeChoice, UpdateAccountInput } from "@duckbot/domain";
import { BellOff, Mail } from "lucide-react";
import {
  ActionDialog,
  Alert,
  AlertDescription,
  AlertTitle,
  AppLogo,
  Box,
  Button,
  Field,
  FieldError,
  FieldLabel,
  Icon,
  Input,
  ListSection,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Switch,
  Text,
  toast,
  PLATFORM,
} from "@duckbot/ui";
import { useForm } from "@tanstack/react-form";
import { useEffect, useMemo, useRef, useState } from "react";
import { allTimeZones, timeZoneLabel } from "../catalog";
import { useNotificationSettings } from "../notifications";
import { EmailSection } from "./email";
import { SecretInput, ConfirmDialog, ErrorState, LoadingRows, errorMessage, submitOnEnter } from "../parts";

const NameSchema = UpdateAccountInput.required({ name: true }).pick({ name: true });

function NameDialog({ open, onOpenChange, name }: { open: boolean; onOpenChange: (o: boolean) => void; name: string }) {
  const update = useUpdateMe();
  const form = useForm({
    defaultValues: { name },
    validators: { onChange: NameSchema },
    onSubmit: async ({ value }) => {
      await update.mutateAsync({ name: value.name.trim() });
      onOpenChange(false);
    },
  });
  const submit = () => {
    if (form.state.isSubmitting) return;
    // The page shows the error of the mutation.
    form.handleSubmit().catch(() => undefined);
  };
  return (
    <form.Subscribe selector={(s) => [s.canSubmit, s.isSubmitting] as const}>
      {([canSubmit, submitting]) => (
        <ActionDialog
          open={open}
          onOpenChange={onOpenChange}
          title="Name"
          description="Your Bots call you by this name."
          error={update.error ? errorMessage(update.error) : null}
          primaryAction={{
            label: "Save",
            disabled: !canSubmit,
            loading: submitting,
            loadingLabel: "Saving…",
            onAction: submit,
          }}
        >
          <form.Field name="name">
            {(field) => (
              <Field data-invalid={field.state.meta.errors.length > 0 || undefined}>
                <FieldLabel htmlFor={field.name}>Name</FieldLabel>
                <Input
                  id={field.name}
                  autoFocus
                  value={field.state.value}
                  onChange={(e: { target: { value: string } }) => field.handleChange(e.target.value)}
                  {...submitOnEnter(submit)}
                  onBlur={field.handleBlur}
                />
                {field.state.meta.errors.length > 0 ? <FieldError>Enter your name.</FieldError> : null}
              </Field>
            )}
          </form.Field>
        </ActionDialog>
      )}
    </form.Subscribe>
  );
}

function TimeZoneSelect({ value }: { value: string }) {
  const update = useUpdateMe();
  const zones = useMemo(() => {
    const all = allTimeZones();
    return all.includes(value) ? all : [value, ...all];
  }, [value]);
  return (
    <Select value={value} onValueChange={(timezone: string) => update.mutate({ timezone })} disabled={update.isPending}>
      <SelectTrigger size="sm" aria-label="Time zone" className="rounded-control">
        <SelectValue>{timeZoneLabel(value)}</SelectValue>
      </SelectTrigger>
      <SelectContent position="popper" align="end" className="max-h-72">
        {zones.map((z) => (
          <SelectItem key={z} value={z}>
            {timeZoneLabel(z)}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

const THEME_LABELS: Record<ThemeChoice, string> = { light: "Light", dark: "Dark", system: "System" };

/** M8 Settings > Account > Theme. Paints at once; the server choice applies on every Surface. */
function ThemeSelect({ value }: { value: ThemeChoice }) {
  const update = useUpdateMe();
  const platform = usePlatform();
  return (
    <Select
      value={value}
      onValueChange={(next: string) => {
        const theme = ThemeChoice.parse(next);
        platform.applyTheme?.(theme);
        update.mutate({ theme });
      }}
      disabled={update.isPending}
    >
      <SelectTrigger size="sm" aria-label="Theme" className="rounded-control">
        <SelectValue>{THEME_LABELS[value]}</SelectValue>
      </SelectTrigger>
      <SelectContent position="popper" align="end">
        {ThemeChoice.options.map((t) => (
          <SelectItem key={t} value={t}>
            {THEME_LABELS[t]}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

export function NotificationsSection({ focus, standalone = false }: { focus: boolean; standalone?: boolean }) {
  const n = useNotificationSettings();
  const openSettings = usePlatform().openNotificationSettings;
  const ref = useRef<HTMLDivElement>(null);
  const unblock = async () => {
    if (openSettings) await openSettings().catch(() => toast.error("Could not open the phone settings. Try again."));
    else if (!n.checkPermission()) toast.error("Notifications are still blocked in this browser.");
  };
  useEffect(() => {
    // Web: bring the section into view (native lists start at the top).
    if (focus && (PLATFORM as string) === "web") ref.current?.scrollIntoView?.({ block: "start" });
  }, [focus, n.preferences.isLoading]);
  if (n.preferences.isLoading) return <LoadingRows />;
  if (!n.preferences.data) return <ErrorState error={n.preferences.error} onRetry={() => n.preferences.refetch()} />;
  return (
    <Box ref={ref} id="notifications" className="flex scroll-mt-4 flex-col gap-3">
      {n.blocked ? (
        <Alert variant="warning">
          <Icon as={BellOff} />
          <AlertTitle>Notifications are blocked</AlertTitle>
          <AlertDescription>
            {n.mobile
              ? "Allow notifications in your phone settings."
              : "Allow notifications for this site in the browser site settings."}
          </AlertDescription>
          <Box className="col-start-2 mt-2 flex flex-row">
            <Button variant="outline" size="sm" onClick={() => void unblock()}>
              {openSettings ? "Open settings" : "Check again"}
            </Button>
          </Box>
        </Alert>
      ) : null}
      <ListSection
        legend={standalone ? undefined : "Notifications"}
        items={[
          {
            id: "device",
            title: n.device.title,
            description: n.unsupported
              ? n.mobile
                ? "Push notifications are unavailable on this phone."
                : "This browser does not support notifications."
              : n.device.description,
            actions: (
              <Switch
                aria-label={n.device.title}
                checked={n.deviceOn}
                disabled={n.blocked || n.unsupported || n.pending}
                onCheckedChange={(on: boolean) => void n.setDeviceEnabled(on)}
              />
            ),
          },
        ]}
      />
      {n.failed && !n.blocked && !n.unsupported ? (
        <Box className="flex flex-row flex-wrap items-center gap-2">
          <Text className="text-sm text-destructive">Could not update this device.</Text>
          <Button
            variant="outline"
            size="sm"
            aria-label="Retry device update"
            loading={n.pending}
            loadingLabel="Retrying…"
            onClick={() => void n.retryDevice()}
          >
            Retry
          </Button>
        </Box>
      ) : null}
      {n.save.error ? (
        <Box className="flex flex-row flex-wrap items-center gap-2">
          <Text className="text-sm text-destructive">Could not save your notification settings.</Text>
          <Button
            variant="outline"
            size="sm"
            aria-label="Retry saving preferences"
            disabled={n.save.isPending}
            onClick={() => {
              if (n.save.variables) n.save.mutate(n.save.variables);
            }}
          >
            Retry
          </Button>
        </Box>
      ) : null}
      <Text className="text-sm text-muted-foreground">
        These events apply to your account. You can change them even when notifications are off on this device.
      </Text>
      <ListSection
        legend="Account events"
        items={[
          {
            id: "needs-you",
            title: <Text as="span">Needs you</Text>,
            description: "Approvals, Secret requests, and Missed Runs.",
            actions: (
              <Switch
                aria-label="Needs you"
                checked={n.preferences.data.needsYou}
                disabled={n.save.isPending}
                onCheckedChange={(on: boolean) => n.save.mutate({ needsYou: on })}
              />
            ),
          },
          {
            id: "done",
            title: <Text as="span">Done while you were away</Text>,
            description: "Results from Routines and Channels.",
            actions: (
              <Switch
                aria-label="Done while you were away"
                checked={n.preferences.data.doneWhileAway}
                disabled={n.save.isPending}
                onCheckedChange={(on: boolean) => n.save.mutate({ doneWhileAway: on })}
              />
            ),
          },
          {
            id: "run-started",
            title: (
              <Text as="span" className="text-muted-foreground">
                Run started on a Desktop
              </Text>
            ),
            description: "Always on. Every remote-started Run is announced on that Desktop.",
            actions: <Switch aria-label="Run started on a Desktop" checked disabled />,
          },
        ]}
      />
    </Box>
  );
}

export function AccountPage({ section, onSignedOut }: { section?: string; onSignedOut: () => void }) {
  const me = useMe();
  const signOut = useSignOut();
  const [editName, setEditName] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  if (me.isPending) return <LoadingRows rows={4} />;
  // A failed refresh, for example without a network, keeps the page.
  if (!me.data) return <ErrorState error={me.error} onRetry={() => me.refetch()} />;
  const user = me.data.user;

  return (
    <Box className="flex flex-col gap-6">
      <ListSection
        legend="You"
        items={[
          {
            id: "name",
            title: "Name",
            value: user.name,
            chevron: true,
            onSelect: () => setEditName(true),
          },
          {
            id: "email",
            title: "Email",
            value: user.email,
          },
        ]}
      />
      <SignInMethods userId={user.id} email={user.email} />
      <ListSection
        legend="Preferences"
        items={[
          {
            id: "timezone",
            title: "Time zone",
            description: "Routines run on this clock",
            actions: <TimeZoneSelect value={user.timezone} />,
          },
          {
            id: "theme",
            title: "Theme",
            description: "Applies on web, Desktop, and phone",
            actions: <ThemeSelect value={user.theme} />,
          },
        ]}
      />
      <EmailSection />
      <ListSection
        items={[
          {
            id: "logout",
            title: "Log out",
            actions: (
              <Button
                variant="outline"
                size="sm"
                loading={signOut.isPending}
                loadingLabel="Logging out…"
                onClick={() =>
                  signOut.mutate(undefined, {
                    onSuccess: onSignedOut,
                    onError: () => toast.error("Could not log out. Try again."),
                  })
                }
              >
                Log out
              </Button>
            ),
          },
          {
            id: "delete",
            title: "Delete account",
            description: "Removes all Bots and data",
            actions: (
              <Button variant="outline" size="sm" onClick={() => setConfirmDelete(true)}>
                Delete
              </Button>
            ),
          },
        ]}
      />
      <NotificationsSection focus={section === "notifications"} />
      {editName ? <NameDialog open={editName} onOpenChange={setEditName} name={user.name} /> : null}
      <ConfirmDialog
        open={confirmDelete}
        onOpenChange={setConfirmDelete}
        title="Delete your account?"
        description="This removes all Bots, Memory and Secrets. You can't undo it."
        confirmLabel="Delete account"
        pendingLabel="Deleting…"
        // No delete-account API yet: the dialog says so instead of pretending.
        error="Account delete is not available yet."
        disabled
        onConfirm={() => undefined}
      />
    </Box>
  );
}

function LinkedIdentity({
  account,
  provider,
}: {
  account: { id: string; accountId: string };
  provider: "google" | "github";
}) {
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

function SignInMethods({ userId, email }: { userId: string; email: string }) {
  const api = useApiClient();
  const config = useFeaturesConfig();
  const nav = useOverlayNavigation();
  const accounts = useQuery({ queryKey: ["sign-in-methods", userId], queryFn: () => api.listAccounts() });
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [linking, setLinking] = useState<string | null>(null);
  const [error, setError] = useState(
    nav.search.get("linkFailed") ? "Could not link this account. Check that the email matches." : "",
  );
  const [selected, select] = useState<{ id: string; title: string; remaining: string[] } | null>(null);
  const [unlinkError, setUnlinkError] = useState("");
  if (accounts.isPending) return <LoadingRows rows={3} />;
  if (accounts.isError) return <ErrorState error={accounts.error} onRetry={() => accounts.refetch()} />;
  const methods = [
    { id: "credential", title: "Email and password" },
    { id: "google", title: "Google" },
    { id: "github", title: "GitHub" },
  ] as const;
  const enabled = (id: (typeof methods)[number]["id"]) => id === "credential" || config.socialProviders.includes(id);
  const usable = methods.filter((m) => enabled(m.id) && accounts.data.some((a) => a.providerId === m.id));
  async function unlink() {
    if (!selected || busy) return;
    setBusy(true);
    setUnlinkError("");
    try {
      await api.unlinkAccount(selected.id);
      select(null);
      await accounts.refetch();
    } catch {
      setUnlinkError("Could not unlink this method. Sign in again and retry.");
    } finally {
      setBusy(false);
    }
  }
  async function link(provider: "google" | "github") {
    setBusy(true);
    setLinking(provider);
    setError("");
    try {
      if (config.openWebAccount) {
        await config.openWebAccount();
        setBusy(false);
        setLinking(null);
        return;
      }
      const result = await api.linkSocial(provider, nav.pathname + "?settings=account");
      if (!result.url || !config.openInPlace) throw new Error();
      config.openInPlace(result.url);
    } catch {
      setError("Could not link this account. Sign in again and retry.");
      setBusy(false);
      setLinking(null);
    }
  }
  async function save(value: string) {
    setBusy(true);
    setError("");
    try {
      await api.setPassword(value);
      setEditing(false);
      await accounts.refetch();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Box className="flex flex-col gap-2">
      <ListSection
        legend="Sign-in methods"
        items={methods.map(({ id, title }) => {
          const linked = accounts.data.find((a) => a.providerId === id);
          const available = enabled(id);
          const remaining = usable.filter((m) => m.id !== id).map((m) => m.title);
          const label = linked
            ? remaining.length
              ? "Unlink"
              : "Linked"
            : !available
              ? "Unavailable"
              : id === "credential"
                ? editing
                  ? "Cancel"
                  : "Set password"
                : config.openWebAccount
                  ? "Link on web"
                  : "Link";
          return {
            id,
            title,
            description: linked ? (
              id === "credential" ? (
                <Text as="span" className="break-all">
                  {email}
                </Text>
              ) : (
                <LinkedIdentity account={linked} provider={id} />
              )
            ) : undefined,
            media: id === "credential" ? <Icon as={Mail} className="size-4" /> : <AppLogo app={id} />,
            actions: (
              <Button
                size="sm"
                variant="outline"
                aria-label={label + " · " + title}
                disabled={busy || (linked ? !remaining.length : !available)}
                loading={linking === id}
                loadingLabel="Opening…"
                onClick={() => {
                  if (linked) {
                    setEditing(false);
                    setError("");
                    setUnlinkError("");
                    select({ id: linked.id, title, remaining });
                    return;
                  }
                  if (id === "credential") {
                    setError("");
                    setEditing(!editing);
                  } else void link(id);
                }}
              >
                {label}
              </Button>
            ),
          };
        })}
      />
      {selected ? (
        <ConfirmDialog
          open
          onOpenChange={(o) => {
            if (!o && !busy) select(null);
          }}
          title={`Unlink ${selected.title}?`}
          description={`You can still sign in with ${selected.remaining.join(" or ")}.`}
          confirmLabel="Unlink"
          pendingLabel="Unlinking…"
          pending={busy}
          error={unlinkError || null}
          onConfirm={() => void unlink()}
        />
      ) : null}
      {editing ? (
        <SecretInput
          label="New password"
          placeholder="New password (8–128 characters)"
          pending={busy}
          autoFocus
          onSubmit={(value) => void save(value)}
        />
      ) : null}
      {error ? <Text className="text-sm text-destructive">{error}</Text> : null}
    </Box>
  );
}

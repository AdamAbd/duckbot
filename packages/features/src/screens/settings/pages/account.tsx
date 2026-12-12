import { useQuery } from "@tanstack/react-query";
import { useFeaturesConfig } from "../../../app/config";
import { useNavigation } from "../../../navigation";
import { useApiClient, useMe, usePlatform, useSignOut, useUpdateMe } from "@duckbot/data";
import { ThemeChoice, UpdateAccountInput } from "@duckbot/domain";
import { Mail } from "lucide-react";
import {
  AppLogo,
  Box,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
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
  Spinner,
  Switch,
  Text,
  PLATFORM,
} from "@duckbot/ui";
import { useForm } from "@tanstack/react-form";
import { useEffect, useMemo, useRef, useState } from "react";
import { allTimeZones, timeZoneLabel } from "../catalog";
import { useNotificationSettings } from "../notifications";
import { EmailSection } from "./email";
import { SecretInput, ConfirmDialog, Drill, ErrorState, LoadingRows, errorMessage, submitOnEnter } from "../parts";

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
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>Name</DialogTitle>
          <DialogDescription>Your Bots call you by this name.</DialogDescription>
        </DialogHeader>
        <Box className="flex flex-col gap-4">
          <form.Field name="name">
            {(field) => (
              <Field data-invalid={field.state.meta.errors.length > 0 || undefined}>
                <FieldLabel htmlFor={field.name}>Name</FieldLabel>
                <Input
                  id={field.name}
                  autoFocus
                  value={field.state.value}
                  onChange={(e: { target: { value: string } }) => field.handleChange(e.target.value)}
                  {...submitOnEnter(() => void form.handleSubmit())}
                  onBlur={field.handleBlur}
                />
                {field.state.meta.errors.length > 0 ? <FieldError>Enter your name.</FieldError> : null}
              </Field>
            )}
          </form.Field>
          {update.error ? <Text className="text-sm text-destructive">{errorMessage(update.error)}</Text> : null}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <form.Subscribe selector={(s) => [s.canSubmit, s.isSubmitting] as const}>
              {([canSubmit, submitting]) => (
                <Button onClick={() => void form.handleSubmit()} disabled={!canSubmit || submitting}>
                  {submitting ? <Spinner data-icon="inline-start" aria-hidden /> : null}
                  Save
                </Button>
              )}
            </form.Subscribe>
          </DialogFooter>
        </Box>
      </DialogContent>
    </Dialog>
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

function NotificationsSection({ focus }: { focus: boolean }) {
  const n = useNotificationSettings();
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // Web: bring the section into view (native lists start at the top).
    if (focus && (PLATFORM as string) === "web") ref.current?.scrollIntoView?.({ block: "start" });
  }, [focus, n.preferences.isLoading]);
  if (n.preferences.isLoading) return <LoadingRows />;
  if (!n.preferences.data)
    return <ErrorState error={n.preferences.error} onRetry={() => void n.preferences.refetch()} />;
  return (
    <Box ref={ref} id="notifications" className="flex scroll-mt-4 flex-col gap-3">
      <ListSection
        legend="Notifications"
        items={[
          {
            id: "device",
            title: n.device.title,
            description: n.blocked
              ? "Blocked in your browser. Allow notifications for this site in the browser site settings."
              : n.unsupported
                ? "This browser does not support notifications."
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
      {n.failed && !n.blocked ? (
        <Text className="text-sm text-destructive">Could not update this device. Try again.</Text>
      ) : null}
      {n.save.error ? (
        <Text className="text-sm text-destructive">Could not save your notification settings. Try again.</Text>
      ) : null}
      <ListSection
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

export function AccountPage({ section, onSignedOut }: { section?: "notifications"; onSignedOut: () => void }) {
  const me = useMe();
  const signOut = useSignOut();
  const [editName, setEditName] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  if (me.isPending) return <LoadingRows rows={4} />;
  if (me.isError) return <ErrorState error={me.error} onRetry={() => void me.refetch()} />;
  const user = me.data.user;

  return (
    <Box className="flex flex-col gap-6">
      <ListSection
        legend="You"
        items={[
          {
            id: "name",
            title: "Name",
            actions: <Drill>{user.name}</Drill>,
            onSelect: () => setEditName(true),
          },
          {
            id: "email",
            title: "Email",
            actions: (
              <Text as="span" className="text-muted-foreground">
                {user.email}
              </Text>
            ),
          },
        ]}
      />
      {PLATFORM === "web" ? <SignInMethods userId={user.id} /> : null}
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
                disabled={signOut.isPending}
                onClick={() => signOut.mutate(undefined, { onSuccess: onSignedOut })}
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
              <Button variant="destructive" size="sm" onClick={() => setConfirmDelete(true)}>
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
        // No delete-account API yet: the dialog says so instead of pretending.
        error="Account delete is not available yet."
        pending
        onConfirm={() => undefined}
      />
    </Box>
  );
}

function SignInMethods({ userId }: { userId: string }) {
  const api = useApiClient();
  const config = useFeaturesConfig();
  const nav = useNavigation();
  const accounts = useQuery({ queryKey: ["sign-in-methods", userId], queryFn: () => api.listAccounts() });
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(
    nav.search.linkFailed ? "Could not link this account. Check that the email matches." : "",
  );
  if (accounts.isPending) return <LoadingRows rows={3} />;
  if (accounts.isError) return <ErrorState error={accounts.error} onRetry={() => void accounts.refetch()} />;
  async function link(provider: "google" | "github") {
    setBusy(true);
    setError("");
    try {
      const result = await api.linkSocial(provider, nav.pathname + "?settings=account");
      if (!result.url || !config.openInPlace) throw new Error();
      config.openInPlace(result.url);
    } catch {
      setError("Could not link this account. Sign in again and retry.");
      setBusy(false);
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
        items={(
          [
            { id: "credential", title: "Email and password" },
            { id: "google", title: "Google" },
            { id: "github", title: "GitHub" },
          ] as const
        ).map(({ id, title }) => {
          const linked = accounts.data.includes(id);
          const available = id === "credential" || config.socialProviders.includes(id);
          const label = linked
            ? "Linked"
            : !available
              ? "Unavailable"
              : id === "credential"
                ? editing
                  ? "Cancel"
                  : "Set password"
                : "Link";
          return {
            id,
            title,
            media: id === "credential" ? <Icon as={Mail} className="size-4" /> : <AppLogo app={id} />,
            actions: (
              <Button
                size="sm"
                variant="outline"
                aria-label={label + " · " + title}
                disabled={busy || linked || !available}
                onClick={() => {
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

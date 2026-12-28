import { useAgents, useDevices, useMe, usePlatform, useUpdateMe } from "@duckbot/data";
import { UpdateAccountInput } from "@duckbot/domain";
import {
  Alert,
  AlertDescription,
  AlertTitle,
  Avatar,
  AvatarFallback,
  Box,
  Button,
  Icon,
  ListSection,
  PLATFORM,
  Skeleton,
  Switch,
  Text,
  toast,
} from "@duckbot/ui";
import { useForm } from "@tanstack/react-form";
import { BellOff, KeyRound, MonitorSmartphone, Pencil, Terminal, TriangleAlert } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { z } from "zod";
import { useFeaturesConfig } from "../../../app/config";
import { initials } from "../../../app/initials";
import { useConfirmIdentity } from "../confirm-identity";
import { useNotificationSettings } from "../notifications";
import {
  ErrorState,
  LoadingRows,
  RetryButton,
  SaveError,
  TextField,
  errorMessage,
  failedToLoad,
  showError,
} from "../parts";
import type { SettingsPageProps } from "../settings-tab";
import { FormDialog, useLogOut } from "../unsaved";
import { EmailSection } from "./email";
import { useLinkMethod } from "./sign-in-methods";
import { inSentence, useSignInMethods } from "./use-sign-in-methods";

const NameSchema = z.object({ name: z.string().trim().pipe(UpdateAccountInput.shape.name.unwrap()) });

function NameDialog({ onClose, name }: { onClose: () => void; name: string }) {
  const update = useUpdateMe();
  const form = useForm({
    defaultValues: { name },
    validators: { onChange: NameSchema },
    onSubmit: async ({ value }) => {
      await update.mutateAsync({ name: value.name.trim() });
      onClose();
    },
  });
  const submit = () => {
    if (form.state.isSubmitting) return;
    // The page shows the error of the mutation.
    form.handleSubmit().catch(() => undefined);
  };
  return (
    <form.Subscribe selector={(s) => [s.canSubmit, s.isSubmitting, s.values.name !== name] as const}>
      {([canSubmit, submitting, changed]) => (
        <FormDialog
          unsaved={changed}
          onClose={onClose}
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
              <TextField
                id={field.name}
                label="Name"
                autoFocus
                value={field.state.value}
                error={
                  field.state.meta.errors.length === 0
                    ? null
                    : field.state.value.trim()
                      ? "Use 120 characters or fewer."
                      : "Enter your name."
                }
                onChange={field.handleChange}
                onEnter={submit}
                onBlur={field.handleBlur}
              />
            )}
          </form.Field>
        </FormDialog>
      )}
    </form.Subscribe>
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
    const section = ref.current;
    if (!focus || (PLATFORM as string) !== "web" || !section?.scrollIntoView) return;
    const show = () => section.scrollIntoView({ block: "start" });
    show();
    // The sections above can load later and move this one away. Follow it until the User does something.
    if (typeof ResizeObserver === "undefined" || !section.parentElement) return;
    const page = new ResizeObserver(show);
    page.observe(section.parentElement);
    const inputs = ["wheel", "touchstart", "pointerdown", "keydown"] as const;
    const stop = () => {
      page.disconnect();
      for (const type of inputs) window.removeEventListener(type, stop, true);
    };
    for (const type of inputs) window.addEventListener(type, stop, true);
    return stop;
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
        <SaveError
          retryLabel="Retry"
          retryName="Retry device update"
          pending={n.pending}
          onRetry={() => void n.retryDevice()}
        >
          Could not update this device.
        </SaveError>
      ) : null}
      {n.save.error ? (
        <SaveError
          retryLabel="Retry"
          retryName="Retry saving preferences"
          pending={n.save.isPending}
          onRetry={() => {
            if (n.save.variables) n.save.mutate(n.save.variables);
          }}
        >
          Could not save your notification settings.
        </SaveError>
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

/** Account does not load: nothing here is certain, but the User can still log out. */
function LoadFailed({ onRetry }: { onRetry: () => unknown }) {
  return (
    <ListSection
      items={[
        {
          id: "failed",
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

export function AccountPage({
  section,
  open,
  onSignedOut,
}: Pick<SettingsPageProps, "section" | "open" | "onSignedOut">) {
  const me = useMe();
  const { accounts, methods } = useSignInMethods();
  const agents = useAgents();
  const devices = useDevices();
  const { logOut, pending: loggingOut, question } = useLogOut(onSignedOut);
  const [editName, setEditName] = useState(false);

  const user = me.data?.user;
  const failed = [me, accounts, devices, agents].filter(failedToLoad);
  const retry = <LoadFailed onRetry={() => Promise.all(failed.map((q) => q.refetch()))} />;
  const linked = methods.filter((m) => m.linked).map((m) => m.title);
  const logOutCard = (
    <ListSection
      items={[
        {
          id: "logout",
          title: "Log out",
          description: "Only on this device",
          actions: (
            <Button variant="outline" size="sm" loading={loggingOut} loadingLabel="Logging out…" onClick={logOut}>
              Log out
            </Button>
          ),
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
      description: accounts.data ? methodNames(linked) : "Loading…",
      chevron: true,
      onSelect: () => open({ show: "sign-in" }),
    },
    {
      id: "devices",
      media: <Icon as={MonitorSmartphone} className="size-4" />,
      title: "Where you're logged in",
      description: devices.data ? deviceCount(devices.data.length - 1) : "Loading…",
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
        {user ? (
          <Avatar className="mb-2 size-16">
            <AvatarFallback>{initials(user.name)}</AvatarFallback>
          </Avatar>
        ) : (
          <Skeleton className="mb-2 size-16 rounded-full" />
        )}
        <Box className="flex max-w-full flex-row items-center gap-1">
          {user ? (
            <Text className="min-w-0 text-center text-2xl font-semibold break-words">{user.name}</Text>
          ) : (
            <Skeleton className="h-8 w-40" />
          )}
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="Edit name"
            disabled={!user}
            onClick={() => setEditName(true)}
          >
            <Icon as={Pencil} />
          </Button>
        </Box>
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
            id: "delete",
            title: "Delete account",
            // M42 adds it.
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
      <NotificationsSection focus={section === "notifications"} />
      {editName && user ? <NameDialog onClose={() => setEditName(false)} name={user.name} /> : null}
      {question}
    </Box>
  );
}

const deviceCount = (others: number) => (others > 0 ? `This device and ${others} more` : "Only this device");
const agentNames = (agents: ReadonlyArray<{ name: string }>) => agents.map((a) => a.name).join(", ") || "None";

import {
  ApiError,
  useDevices,
  useMe,
  useNotificationSettings,
  usePlatform,
  useSendTestNotification,
  useSwitchNotificationDevice,
  useTelegramSettings,
  useUpdateNotificationSettings,
  type PlatformKind,
} from "@duckbot/data";
import {
  DESKTOP_CHECK_MS,
  NOTIFICATION_CHOICES,
  notificationChoice,
  type LoggedInDevice,
  type NotificationChoice,
  type NotificationDevice,
  type TestNotificationResult,
} from "@duckbot/domain";
import {
  Alert,
  AlertDescription,
  AlertTitle,
  AppLogo,
  Box,
  Button,
  Icon,
  InlineEmpty,
  ListSection,
  NOTIFICATION_OPTIONS,
  NotificationPicker,
  SectionHeader,
  Skeleton,
  Switch,
  Text,
  toast,
} from "@duckbot/ui";
import { Bell, Globe, Laptop, Mail, Smartphone, TriangleAlert } from "lucide-react";
import { useState, type ReactNode } from "react";
import { APPS, SOME_APP } from "../device-apps";
import { RetryButton, errorMessage, failedToLoad, saveOrToast } from "../parts";
import type { SettingsPageProps } from "../settings-tab";
import { useThisDevice } from "../this-device";
import { QuietHoursSection } from "./quiet-hours";

const DESCRIPTION: Record<NotificationChoice, string> = {
  "needs-you": "Approvals, Secret requests and missed Runs.",
  everything: "Also Routine results and Channel replies.",
  nothing: "New items wait in Desk.",
};

const DEVICE: Record<PlatformKind, { title: string; noun: string; icon: typeof Globe }> = {
  web: { title: "This browser", noun: "this browser", icon: Globe },
  desktop: { title: "This Desktop", noun: "this Desktop", icon: Laptop },
  mobile: { title: "This phone", noun: "this phone", icon: Smartphone },
};

const FAILED = { check: "Couldn’t check", on: "Couldn’t turn on", off: "Couldn’t turn off" };

type ThisDevice = ReturnType<typeof useThisDevice>;

/** Settings > Notifications (Figma 13.02 to 13.06). */
export function NotificationsPage({ params, open }: Pick<SettingsPageProps, "params" | "open">) {
  const settings = useNotificationSettings();
  const save = useUpdateNotificationSettings();
  const device = useThisDevice();
  const loggedIn = useDevices();
  const current = loggedIn.data?.find((d) => d.current);
  const me = useMe();
  const telegram = useTelegramSettings();
  // The choice shows at once. After a failed save, the last choice comes back.
  const choice = settings.data && notificationChoice({ ...settings.data, ...(save.isPending ? save.variables : {}) });
  const isLoading = (query: { isPending: boolean; isPaused: boolean }) => query.isPending && !query.isPaused;
  // A part that loads later moves the controls below it. So the controls below the cards come together, at the end.
  const settled =
    !isLoading(settings) &&
    !isLoading(loggedIn) &&
    !isLoading(me) &&
    !isLoading(device.devices) &&
    // A failed first check has no state to wait for.
    (device.state !== "loading" || device.failure !== null);
  const choose = (next: NotificationChoice) =>
    saveOrToast({
      key: "notifications",
      title: "Couldn’t save",
      description: () => "Your last choice is back.",
      save: () => save.mutateAsync(NOTIFICATION_CHOICES[next]),
    });

  return (
    <Box className="flex flex-col gap-6">
      {device.state === "blocked" ? (
        <BlockedNotice device={device} current={current} />
      ) : device.firstTime && choice && choice !== "nothing" ? (
        <Alert>
          <Icon as={Bell} />
          <AlertTitle>{`Turn on ${DEVICE[device.kind].noun}`}</AlertTitle>
          <AlertDescription>Know when a Bot needs you.</AlertDescription>
          <Box className="col-start-2 mt-2 flex flex-row">
            <Button
              size="sm"
              loading={device.pending}
              loadingLabel="Turning on…"
              onClick={() => void device.change(true)}
            >
              Turn on
            </Button>
          </Box>
        </Alert>
      ) : null}
      <Box className="flex flex-col gap-2">
        <SectionHeader title="Tell me about" />
        {choice ? (
          <>
            <NotificationPicker
              label="Tell me about"
              value={choice}
              onValueChange={(next) => {
                if (next !== choice) choose(next);
              }}
            />
            <Text className="text-sm text-muted-foreground">{DESCRIPTION[choice]}</Text>
          </>
        ) : failedToLoad(settings) ? (
          <InlineEmpty
            icon={<Icon as={TriangleAlert} />}
            title="Couldn’t load your notification settings"
            description="Your devices keep their last settings."
          >
            <RetryButton onRetry={() => settings.refetch()} />
          </InlineEmpty>
        ) : (
          <Box
            className={device.kind === "web" ? "flex flex-row gap-2 md:gap-3" : "flex flex-row gap-3 md:gap-4"}
            role="progressbar"
            aria-label="Loading"
          >
            {NOTIFICATION_OPTIONS.map(({ value }) => (
              <Skeleton
                key={value}
                className={
                  device.kind === "web"
                    ? "h-26 flex-1 rounded-2xl! bg-track md:h-31"
                    : "h-26 flex-1 rounded-surface md:h-31"
                }
              />
            ))}
          </Box>
        )}
      </Box>
      <DeviceSection
        device={device}
        current={current}
        settled={settled}
        // The box keeps the height of the header, so the switches stay in their place.
        action={
          settled && choice && choice !== "nothing" ? (
            <SendTest device={device} disabled={save.isPending} />
          ) : (
            <Box className="h-7" />
          )
        }
      />
      {failedToLoad(settings) ? null : (
        <QuietHoursSection
          hours={settled && settings.data ? settings.data.quietHours : null}
          timezone={me.data?.user.timezone ?? "UTC"}
          editing={params["edit"] === "quiet-hours"}
          onEdit={(on) => (on ? open({ edit: "quiet-hours" }) : open({}, { replace: true }))}
        />
      )}
      {failedToLoad(settings) ? null : (
        <ChatInOtherAppsSection telegram={telegram.data} settled={settled} open={open} />
      )}
      <Text className="text-sm text-muted-foreground">A Desktop always shows when a Run starts on it.</Text>
    </Box>
  );
}

function ChatInOtherAppsSection({
  telegram,
  settled,
  open,
}: {
  telegram: ReturnType<typeof useTelegramSettings>["data"];
  settled: boolean;
  open: SettingsPageProps["open"];
}) {
  if (!settled) {
    return (
      <Box className="flex flex-col gap-2">
        <SectionHeader title="Chat in other apps" />
        <Skeleton className="h-[116px] w-full rounded-2xl! bg-track" />
      </Box>
    );
  }
  const connected = telegram?.status === "connected";
  const accountValue = telegram?.account?.username
    ? `@${telegram.account.username}`
    : (telegram?.account?.firstName ?? "Connected");
  return (
    <ListSection
      legend="Chat in other apps"
      items={[
        {
          id: "telegram",
          media: <AppLogo app="telegram" size={20} />,
          title: "Telegram",
          description: "Chat with a Bot and answer Approvals",
          ...(connected
            ? {
                value: accountValue,
                chevron: true,
                onSelect: () => open({ view: "telegram" }),
              }
            : {
                actions: (
                  <Button variant="outline" size="sm" onClick={() => open({ view: "telegram" })}>
                    Connect
                  </Button>
                ),
              }),
        },
        {
          id: "email",
          media: <Icon as={Mail} className="size-4" />,
          title: "Email",
          description: "Each Bot has its own address",
          chevron: true,
          onSelect: () => open({}, { tab: "email" }),
        },
      ]}
    />
  );
}

/** One notification to each device that is on. The server uses its send path for real notifications. */
function SendTest({ device, disabled }: { device: ThisDevice; disabled: boolean }) {
  const send = useSendTestNotification();
  const otherDesktop = device.devices.data?.some((d) => !d.current && d.app === "desktop" && d.state === "on");
  return (
    <Button
      variant="outline"
      size="sm"
      // The server must have the selected card first.
      disabled={disabled}
      loading={send.isPending}
      loadingLabel="Sending…"
      onClick={() =>
        // `mutateAsync`: the Toast comes also after Settings closes.
        void send.mutateAsync().then(
          (result) => showTestResult(result, !!otherDesktop),
          (error: unknown) =>
            toast.error("Couldn’t send a test", {
              id: TEST_TOAST,
              description: error instanceof ApiError ? errorMessage(error) : "Check your connection.",
            }),
        )
      }
    >
      Send a test
    </Button>
  );
}

const TEST_TOAST = "test-notification";
const devicesText = (n: number) => `${n} ${n === 1 ? "device" : "devices"}`;

function showTestResult({ sent, closed, failed }: TestNotificationResult, otherDesktop: boolean) {
  if (sent + closed + failed === 0)
    return toast("No device is on", { id: TEST_TOAST, description: "Turn on a device first." });
  const description = [
    closed > 0 ? `${closed === 1 ? "A Desktop is" : `${closed} Desktops are`} not open.` : "",
    failed > 0 ? `${devicesText(failed)} did not get it.` : "",
  ]
    .filter(Boolean)
    .join(" ");
  if (sent === 0) return toast.error("No device got the test", { id: TEST_TOAST, description });
  toast.success(`Test sent to ${devicesText(sent)}`, {
    id: TEST_TOAST,
    description:
      description ||
      // It has no push address, so it asks the server each 30 seconds.
      (otherDesktop
        ? `A Desktop can take ${DESKTOP_CHECK_MS / 1000} seconds.`
        : "Nothing there? Check the device settings."),
  });
}

function BlockedNotice({ device, current }: { device: ThisDevice; current: LoggedInDevice | undefined }) {
  const openSettings = usePlatform().openNotificationSettings;
  const phone = device.kind === "mobile";
  // The server names a browser `Chrome on macOS`.
  const browser = current?.name.match(/^(.+) on /)?.[1];
  const who = phone ? (current?.app === "android" ? "Android" : "Your phone") : (browser ?? "This browser");
  const allow = async () => {
    if (openSettings) await openSettings().catch(() => toast.error("Could not open the phone settings. Try again."));
    else if ((await device.check()) === "blocked") toast(`${who} still blocks notifications`, { id: "still-blocked" });
  };
  return (
    <Alert className={device.kind === "web" ? "rounded-2xl border-0 bg-track p-4 shadow-none" : undefined}>
      <Icon as={TriangleAlert} />
      <AlertTitle>{`${who} blocks notifications`}</AlertTitle>
      <AlertDescription>
        {phone
          ? "Allow them for Duck Bot in your phone settings."
          : `Allow them in the site settings of ${browser ?? "this browser"}.`}
      </AlertDescription>
      <Box className="col-start-2 mt-2 flex flex-row">
        <Button variant="outline" size="sm" onClick={() => void allow()}>
          {openSettings ? "Open settings" : "Check again"}
        </Button>
      </Box>
    </Alert>
  );
}

/** `Chrome on Mac` is `Chrome` and `On Mac`. */
function otherDevice({ name, app }: NotificationDevice) {
  const browser = app === "web" ? name.match(/^(.+) on (.+)$/) : null;
  return browser
    ? { title: browser[1]!, about: `On ${browser[2]!}` }
    : { title: name, about: (app ? APPS[app] : SOME_APP).label };
}

/** This device first, then the other ones. */
function DeviceSection({
  device,
  current,
  settled,
  action,
}: {
  device: ThisDevice;
  current: LoggedInDevice | undefined;
  settled: boolean;
  action: ReactNode;
}) {
  const { title, noun, icon } = DEVICE[device.kind];
  const { state, failure } = device;
  const others = device.devices.data?.filter((d) => !d.current) ?? [];
  const switchDevice = useSwitchNotificationDevice();
  /** The changes of the other devices that did not finish, by ID. */
  const [changes, setChanges] = useState<Record<string, { on: boolean; failed: boolean }>>({});
  const change = async (id: string, on: boolean) => {
    setChanges((all) => ({ ...all, [id]: { on, failed: false } }));
    const failed = await switchDevice(id, on).then(
      () => false,
      () => true,
    );
    setChanges(({ [id]: _, ...rest }) => (failed ? { ...rest, [id]: { on, failed } } : rest));
  };
  if (!settled)
    return (
      <Box className="flex flex-col gap-2">
        <SectionHeader title="Devices" action={device.kind === "web" ? undefined : action} />
        <Skeleton
          className={device.kind === "web" ? "h-[189px] w-full rounded-2xl! bg-track" : "h-16 w-full rounded-surface"}
        />
      </Box>
    );
  const problem = failure ? FAILED[failure] : state === "blocked" ? "Blocked" : null;
  const about =
    state === "unsupported"
      ? `${title} can’t show notifications`
      : device.kind === "desktop"
        ? // The Desktop app cannot read a refusal of the system.
          "If nothing shows, allow Duck Bot in the notification settings of your system."
        : current?.name;
  const thisDevice = {
    id: "this-device",
    media: <Icon as={icon} className="size-4" />,
    title,
    description: problem ? <Problem>{problem}</Problem> : about,
    actions: failure ? (
      <TryAgain noun={noun} pending={device.pending} onClick={() => void device.retry()} />
    ) : (
      <Switch
        aria-label={title}
        checked={state === "on"}
        disabled={state === "blocked" || state === "unsupported" || device.pending}
        onCheckedChange={(on: boolean) => void device.change(on)}
      />
    ),
  };
  const row = (other: NotificationDevice) => {
    const blocked = other.state === "blocked";
    const { title, about } = otherDevice(other);
    const changing = changes[other.id];
    // The list can show the new state after a lost answer. Then nothing failed.
    const failed = changing?.failed && !blocked && other.state !== (changing.on ? "on" : "off");
    return {
      id: other.id,
      media: <Icon as={(other.app ? APPS[other.app] : SOME_APP).icon} className="size-4" />,
      title,
      description: failed ? (
        <Problem>{FAILED[changing.on ? "on" : "off"]}</Problem>
      ) : blocked ? (
        <Problem>Blocked</Problem>
      ) : (
        about
      ),
      actions: failed ? (
        <TryAgain noun={other.name} pending={false} onClick={() => void change(other.id, changing.on)} />
      ) : (
        <Switch
          aria-label={other.name}
          checked={changing && !changing.failed ? changing.on : other.state === "on"}
          disabled={blocked || (changing && !changing.failed)}
          onCheckedChange={(on: boolean) => void change(other.id, on)}
        />
      ),
    };
  };
  return (
    <Box className="flex flex-col gap-2">
      <ListSection legend="Devices" action={action} items={[thisDevice, ...others.map(row)]} />
      {failedToLoad(device.devices) ? (
        <Box className="flex flex-row items-center justify-between gap-3">
          <Text className="text-sm text-muted-foreground">Couldn’t load your other devices</Text>
          <RetryButton onRetry={() => device.devices.refetch()} />
        </Box>
      ) : null}
    </Box>
  );
}

function Problem({ children }: { children: string }) {
  return (
    <Text as="span" className="text-destructive">
      {children}
    </Text>
  );
}

function TryAgain({ noun, pending, onClick }: { noun: string; pending: boolean; onClick: () => void }) {
  return (
    <Button
      variant="outline"
      size="sm"
      aria-label={`Try again on ${noun}`}
      loading={pending}
      loadingLabel="Trying…"
      onClick={onClick}
    >
      Try again
    </Button>
  );
}

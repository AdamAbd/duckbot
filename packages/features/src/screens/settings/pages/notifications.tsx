import {
  useDevices,
  useNotificationSettings,
  usePlatform,
  useUpdateNotificationSettings,
  type PlatformKind,
} from "@duckbot/data";
import {
  NOTIFICATION_CHOICES,
  notificationChoice,
  type LoggedInDevice,
  type NotificationChoice,
} from "@duckbot/domain";
import {
  Alert,
  AlertDescription,
  AlertTitle,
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
import { Bell, Globe, Laptop, Smartphone, TriangleAlert } from "lucide-react";
import { RetryButton, failedToLoad, saveOrToast } from "../parts";
import { useThisDevice } from "../this-device";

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
export function NotificationsPage() {
  const settings = useNotificationSettings();
  const save = useUpdateNotificationSettings();
  const device = useThisDevice();
  const current = useDevices().data?.find((d) => d.current);
  // The choice shows at once. After a failed save, the last choice comes back.
  const choice = settings.data && notificationChoice({ ...settings.data, ...(save.isPending ? save.variables : {}) });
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
          <Box className="flex flex-row gap-3 md:gap-4" role="progressbar" aria-label="Loading">
            {NOTIFICATION_OPTIONS.map(({ value }) => (
              <Skeleton key={value} className="h-26 flex-1 rounded-surface md:h-31" />
            ))}
          </Box>
        )}
      </Box>
      <DeviceSection device={device} current={current} />
      <Text className="text-sm text-muted-foreground">A Desktop always shows when a Run starts on it.</Text>
    </Box>
  );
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
    <Alert>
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

/** M43 adds the other devices to this list. */
function DeviceSection({ device, current }: { device: ThisDevice; current: LoggedInDevice | undefined }) {
  const { title, noun, icon } = DEVICE[device.kind];
  const { state, failure } = device;
  // A failed first check has no state to wait for.
  if (state === "loading" && !failure)
    return (
      <Box className="flex flex-col gap-2">
        <SectionHeader title="Devices" />
        <Skeleton className="h-16 w-full rounded-surface" />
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
  return (
    <ListSection
      legend="Devices"
      items={[
        {
          id: "this-device",
          media: <Icon as={icon} className="size-4" />,
          title,
          description: problem ? (
            <Text as="span" className="text-destructive">
              {problem}
            </Text>
          ) : (
            about
          ),
          actions: failure ? (
            <Button
              variant="outline"
              size="sm"
              aria-label={`Try again on ${noun}`}
              loading={device.pending}
              loadingLabel="Trying…"
              onClick={() => void device.retry()}
            >
              Try again
            </Button>
          ) : (
            <Switch
              aria-label={title}
              checked={state === "on"}
              disabled={state === "blocked" || state === "unsupported" || device.pending}
              onCheckedChange={(on: boolean) => void device.change(on)}
            />
          ),
        },
      ]}
    />
  );
}

import { useDevices, useLogOutDevice } from "@duckbot/data";
import type { DeviceApp, LoggedInDevice } from "@duckbot/domain";
import { ActionDialog, Box, Button, Icon, ListSection, Text, toast } from "@duckbot/ui";
import { Globe, Laptop, MonitorSmartphone, Smartphone } from "lucide-react";
import { useState } from "react";
import { relativeDay } from "../catalog";
import { useConfirmIdentity } from "../confirm-identity";
import { NotReady, errorMessage } from "../parts";
import type { SettingsPageProps } from "../settings-tab";
import { useLogOut } from "../unsaved";

const APPS: Record<DeviceApp, { label: string; icon: typeof Globe }> = {
  web: { label: "Web", icon: Globe },
  desktop: { label: "Desktop app", icon: Laptop },
  android: { label: "Android app", icon: Smartphone },
  ios: { label: "iPhone app", icon: Smartphone },
};
/** An app from before the server saved it. It says its name after its next update. */
const SOME_APP = { label: "App", icon: MonitorSmartphone };
const appOf = (device: LoggedInDevice) => (device.app ? APPS[device.app] : SOME_APP);

/** `5 minutes ago`, `2 hours ago`, `Yesterday`. The server knows the time to some minutes only. */
export function lastUsed(iso: string, now = new Date()): string {
  const minutes = Math.floor((now.getTime() - new Date(iso).getTime()) / 60_000);
  if (minutes < 5) return "Just now";
  if (minutes < 60) return `${minutes} minutes ago`;
  const day = relativeDay(iso, now);
  if (day !== "today") return day.charAt(0).toUpperCase() + day.slice(1);
  const hours = Math.floor(minutes / 60);
  return `${hours} ${hours === 1 ? "hour" : "hours"} ago`;
}

/** `Pixel 9 and Chrome on Windows`. A long list ends with `and 4 others`. */
export function deviceNames(devices: readonly LoggedInDevice[]): string {
  const names = devices.map((d) => d.name);
  const shown = names.length > 3 ? [...names.slice(0, 2), `${names.length - 2} others`] : names;
  return shown.length < 2 ? (shown[0] ?? "") : `${shown.slice(0, -1).join(", ")} and ${shown.at(-1)}`;
}
const count = (devices: readonly LoggedInDevice[]) =>
  devices.length === 1 ? devices[0]!.name : `${devices.length} devices`;

const ALL = "logout-all";

/** Settings → Account → `Where you're logged in`. A row goes away only after the server ended its session. */
export function DevicesPage({ params, open, onSignedOut }: Pick<SettingsPageProps, "params" | "open" | "onSignedOut">) {
  const devices = useDevices();
  const end = useLogOutDevice();
  const thisDevice = useLogOut(onSignedOut);
  const [askAll, setAskAll] = useState(false);
  /** The ID of a device, or `ALL`. One at a time. */
  const [ending, setEnding] = useState<string | null>(null);
  const others = devices.data?.filter((d) => !d.current) ?? [];
  const confirm = useConfirmIdentity({
    page: "settings=account&show=devices",
    params,
    ready: devices.data !== undefined,
    clear: () => open({ show: "devices" }, { replace: true }),
    resume: (action) => {
      if (action === ALL) return setAskAll(others.length > 0);
      const device = others.find((d) => action === `logout:${d.id}`);
      if (device) void logOut([device], device.id);
    },
  });

  const logOut = async (ended: readonly LoggedInDevice[], id?: string) => {
    setEnding(id ?? ALL);
    try {
      await confirm.run(id === undefined ? ALL : `logout:${id}`, () => end(id));
    } catch (error) {
      toast.error(`Couldn't log out ${count(ended)}`, {
        id: "logout-device-failed",
        description: error instanceof TypeError ? "Check your connection." : errorMessage(error),
        action: { label: "Try again", onClick: () => void logOut(ended, id) },
      });
    }
    setEnding(null);
    setAskAll(false);
  };

  if (!devices.data) return <NotReady queries={[devices]} rows={3} />;
  const row = (device: LoggedInDevice) => ({
    id: device.id,
    media: <Icon as={appOf(device).icon} className="size-4" />,
    title: device.name,
  });

  return (
    <Box className="flex flex-col gap-6">
      <ListSection
        legend="This device"
        items={devices.data
          .filter((d) => d.current)
          .map((device) => ({
            ...row(device),
            description: appOf(device).label,
            actions: (
              <Button
                variant="outline"
                size="sm"
                aria-label="Log out this device"
                loading={thisDevice.pending}
                loadingLabel="Logging out…"
                onClick={thisDevice.logOut}
              >
                Log out
              </Button>
            ),
          }))}
      />
      {others.length > 0 ? (
        <ListSection
          legend="Other devices"
          action={
            <Button
              variant="ghost"
              size="sm"
              disabled={ending !== null}
              loading={confirm.checking === ALL}
              loadingLabel="Opening…"
              onClick={() => void confirm.check(ALL, () => setAskAll(true))}
            >
              Log out all
            </Button>
          }
          items={others.map((device) => ({
            ...row(device),
            description: `${appOf(device).label} · ${lastUsed(device.lastUsedAt)}`,
            actions: (
              <Button
                variant="outline"
                size="sm"
                aria-label={`Log out ${device.name}`}
                disabled={ending !== null && ending !== device.id}
                // Not while `Confirm it's you` is open: its answer can be `Cancel`.
                loading={ending === device.id && !confirm.asking}
                loadingLabel="Logging out…"
                onClick={() => void logOut([device], device.id)}
              >
                Log out
              </Button>
            ),
          }))}
        />
      ) : null}
      <Text className="text-sm text-muted-foreground">
        {others.length > 0
          ? "You don't know a device? Log it out, then change your password."
          : "You are not logged in on another device."}
      </Text>
      <ActionDialog
        open={askAll && others.length > 0 && !confirm.asking}
        onOpenChange={setAskAll}
        title={`Log out ${count(others)}?`}
        description={`${deviceNames(others)} ${others.length === 1 ? "needs" : "need"} a new sign-in. Your Bots keep working.`}
        primaryAction={{
          label: "Log out",
          loading: ending === ALL,
          loadingLabel: "Logging out…",
          onAction: () => void logOut(others),
        }}
      />
      {confirm.dialog}
      {thisDevice.question}
    </Box>
  );
}

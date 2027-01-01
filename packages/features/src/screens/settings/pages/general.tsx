import { ApiError, useMe, usePlatform, useUpdateMe, type LaunchAtLogin } from "@duckbot/data";
import type { SendWith, ThemeChoice, UpdateAccountInput } from "@duckbot/domain";
import {
  Alert,
  AlertDescription,
  AlertTitle,
  Box,
  Button,
  Combobox,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxItem,
  ComboboxList,
  ComboboxTrigger,
  Icon,
  ListSection,
  SectionHeader,
  Switch,
  Text,
  ThemePicker,
  ToggleGroup,
  ToggleGroupItem,
  toast,
} from "@duckbot/ui";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Globe } from "lucide-react";
import { useMemo, useState } from "react";
import { useFeaturesConfig } from "../../../app/config";
import { isTimeZoneKept, keepTimeZone, useDeviceTimeZone } from "../../../app/device-zone";
import { useOnAppFocus } from "../../../app/focus";
import { modEnterLabel } from "../../../app/send-with";
import { ErrorState, LoadingRows, saveOrToast } from "../parts";
import { cityOf, matchesCity, sameClock, timeZoneChoices, timeZoneLabel, zoneOffset } from "../time-zones";

/** Settings > General (Figma 09.05). Each setting is one component. */
export function GeneralPage() {
  const me = useMe();
  const launchAtLogin = usePlatform().launchAtLogin;
  if (me.isPending) return <LoadingRows rows={4} />;
  // A failed refresh, for example without a network, keeps the page.
  if (!me.data) return <ErrorState error={me.error} onRetry={() => me.refetch()} />;
  const { id, theme, timezone, sendWith, advancedMode } = me.data.user;
  return (
    <Box className="flex flex-col gap-6">
      <TimeZoneNotice userId={id} zone={timezone} />
      <ThemeSetting value={theme} />
      <ChatSettings sendWith={sendWith} advancedMode={advancedMode} />
      <TimeZoneSetting value={timezone} />
      {launchAtLogin ? <OpenAtLogin launch={launchAtLogin} /> : null}
    </Box>
  );
}

/** The choice shows at once. If the save fails, the old choice comes back and one Toast offers `Try again`. */
function useSave() {
  const { mutateAsync } = useUpdateMe();
  return (what: "the theme" | "the time zone" | "Send with" | "Advanced Mode", body: UpdateAccountInput) =>
    saveOrToast({
      key: what,
      title: `Couldn’t save ${what}`,
      description: (error) => (error instanceof ApiError && error.message ? error.message : "Check your connection."),
      save: () => mutateAsync(body),
    });
}

function ThemeSetting({ value }: { value: ThemeChoice }) {
  const save = useSave();
  return (
    <Box className="flex flex-col gap-2">
      <SectionHeader title="Theme" />
      <ThemePicker
        label="Theme"
        value={value}
        onValueChange={(theme) => {
          if (theme !== value) save("the theme", { theme });
        }}
      />
    </Box>
  );
}

function ChatSettings({ sendWith, advancedMode }: { sendWith: SendWith; advancedMode: boolean }) {
  const save = useSave();
  const mobile = usePlatform().kind === "mobile";
  return (
    <ListSection
      legend="Chat"
      items={[
        ...(mobile
          ? []
          : [
              {
                id: "send-with",
                title: "Send with",
                description: `${sendWith === "enter" ? "Shift + Enter" : "Enter"} adds a new line`,
                actions: (
                  <ToggleGroup
                    type="single"
                    variant="track"
                    size="sm"
                    aria-label="Send with"
                    value={sendWith}
                    onValueChange={(next: string) => {
                      if (next && next !== sendWith) save("Send with", { sendWith: next as SendWith });
                    }}
                  >
                    <ToggleGroupItem value="enter">Enter</ToggleGroupItem>
                    <ToggleGroupItem value="mod-enter">{modEnterLabel()}</ToggleGroupItem>
                  </ToggleGroup>
                ),
              },
            ]),
        {
          id: "advanced-mode",
          title: "Advanced Mode",
          description: mobile ? "Show steps and thinking" : "Show the steps and thinking for each reply",
          actions: (
            <Switch
              aria-label="Advanced Mode"
              checked={advancedMode}
              onCheckedChange={(on: boolean) => save("Advanced Mode", { advancedMode: on })}
            />
          ),
        },
      ]}
    />
  );
}

function TimeZoneSetting({ value }: { value: string }) {
  const mobile = usePlatform().kind === "mobile";
  return (
    <ListSection
      legend="Time"
      items={[
        {
          id: "timezone",
          title: "Time zone",
          description: mobile ? "Used by Routines" : "Routines run on this clock",
          actions: <TimeZonePicker value={value} />,
        },
      ]}
    />
  );
}

function TimeZonePicker({ value }: { value: string }) {
  const save = useSave();
  const mobile = usePlatform().kind === "mobile";
  const zones = useMemo(() => timeZoneChoices(value), [value]);
  return (
    <Combobox
      // A click outside closes only the list, not Settings.
      modal
      items={zones}
      value={value}
      itemToStringLabel={cityOf}
      filter={matchesCity}
      onValueChange={(timezone: string | null) => {
        if (timezone && timezone !== value) save("the time zone", { timezone });
      }}
    >
      <ComboboxTrigger
        aria-label="Time zone"
        className="focus-line flex h-7 shrink-0 flex-row items-center gap-1.5 rounded-control border border-input bg-raised pr-2 pl-2.5 text-sm whitespace-nowrap shadow-solid-raised outline-none hover:bg-muted focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 active:bg-accent"
      >
        {timeZoneLabel(value)}
      </ComboboxTrigger>
      <ComboboxContent align="end" className="w-70" {...(mobile ? { drawerTitle: "Time zone" } : {})}>
        <ComboboxInput placeholder="Search a city" aria-label="Search a city" showTrigger={false} />
        <ComboboxEmpty>No city found</ComboboxEmpty>
        <ComboboxList>
          {(zone: string) => (
            <ComboboxItem key={zone} value={zone}>
              <Text as="span" className="min-w-0 flex-1 truncate">
                {cityOf(zone)}
              </Text>
              <Text as="span" className="text-muted-foreground">
                {zoneOffset(zone)}
              </Text>
            </ComboboxItem>
          )}
        </ComboboxList>
      </ComboboxContent>
    </Combobox>
  );
}

/** The device has a different clock. Nothing changes before the User selects `Use`. */
function TimeZoneNotice({ userId, zone }: { userId: string; zone: string }) {
  const { storage } = useFeaturesConfig();
  const save = useSave();
  const device = useDeviceTimeZone();
  const web = usePlatform().kind === "web";
  const [, setKept] = useState("");
  const same = useMemo(() => !device || sameClock(device, zone), [device, zone]);
  if (!device || same || isTimeZoneKept(storage, userId, device)) return null;
  return (
    <Alert
      className={
        web
          ? "md:gap-y-0 md:px-3.5 md:py-3.5 md:has-[>svg]:grid-cols-[auto_1fr_auto] md:*:[svg]:self-center md:*:[svg]:translate-y-0"
          : undefined
      }
    >
      <Icon as={Globe} />
      <AlertTitle>{`You are in ${cityOf(device)} now`}</AlertTitle>
      <AlertDescription>{`Routines still run on ${cityOf(zone)} time.`}</AlertDescription>
      <Box
        className={
          web
            ? "col-start-2 mt-2 flex flex-row flex-wrap gap-2 md:col-start-3 md:row-span-2 md:row-start-1 md:mt-0 md:max-w-72 md:self-center md:justify-end"
            : "col-start-2 mt-2 flex flex-row flex-wrap gap-2"
        }
      >
        <Button
          variant="outline"
          size="sm"
          onClick={() => {
            keepTimeZone(storage, userId, device);
            setKept(device);
          }}
        >
          {`Keep ${cityOf(zone)}`}
        </Button>
        <Button size="sm" onClick={() => save("the time zone", { timezone: device })}>
          {`Use ${cityOf(device)}`}
        </Button>
      </Box>
    </Alert>
  );
}

/** Desktop only. The system has the state: the User can change it there at any time. */
function OpenAtLogin({ launch }: { launch: LaunchAtLogin }) {
  const status = useQuery({
    queryKey: ["launch-at-login"],
    queryFn: () => launch.status(),
    staleTime: 0,
    networkMode: "always",
  });
  useOnAppFocus(() => void status.refetch());
  const change = useMutation({
    mutationFn: (on: boolean) => launch.setEnabled(on),
    networkMode: "always",
    onSettled: () => status.refetch(),
    onError: (_error, on) =>
      toast.error("Couldn’t change Open at login", {
        action: { label: "Try again", onClick: () => change.mutate(on) },
      }),
  });
  const openSettings = () =>
    launch.openSettings().catch(() => toast.error("Couldn’t open the system settings. Try again."));
  const blocked = status.data?.state === "blocked";
  const on = change.isPending ? change.variables : status.data?.state === "on";
  return (
    <ListSection
      legend="This desktop"
      items={[
        {
          id: "open-at-login",
          title: "Open at login",
          description: blocked ? (
            <Text as="span" className="text-destructive">{`${status.data?.system} turned this off`}</Text>
          ) : status.isError ? (
            "Couldn’t read the setting of this desktop"
          ) : (
            "Bots can use this desktop after a restart"
          ),
          actions: blocked ? (
            <Button variant="outline" size="sm" onClick={() => void openSettings()}>
              Open settings
            </Button>
          ) : status.isError ? (
            <Button variant="outline" size="sm" onClick={() => void status.refetch()}>
              Try again
            </Button>
          ) : (
            <Switch
              aria-label="Open at login"
              checked={on}
              disabled={!status.data || change.isPending}
              onCheckedChange={(next: boolean) => change.mutate(next)}
            />
          ),
        },
      ]}
    />
  );
}

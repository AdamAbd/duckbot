import { usePlatform, useUpdateNotificationSettings } from "@duckbot/data";
import { isInQuietHours, type NotificationSettings } from "@duckbot/domain";
import {
  Box,
  Button,
  Field,
  FieldLabel,
  Icon,
  ListSection,
  PLATFORM,
  SectionHeader,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Skeleton,
  Switch,
  Text,
} from "@duckbot/ui";
import { Clock, Moon } from "lucide-react";
import { useState } from "react";
import { useNow } from "../../desk/shared";
import { errorMessage, saveOrToast } from "../parts";
import { cityOf } from "../time-zones";
import { FormDialog } from "../unsaved";

type Hours = NotificationSettings["quietHours"];

const TIMES = Array.from(
  { length: 48 },
  (_, i) => `${String(Math.floor(i / 2)).padStart(2, "0")}:${i % 2 ? "30" : "00"}`,
);

/** One range for all Bots (Figma 13.04 G72 and G73). `null`: it loads, and the row keeps its place. */
export function QuietHoursSection({
  hours,
  timezone,
  editing,
  onEdit,
}: {
  hours: Hours | null;
  timezone: string;
  editing: boolean;
  onEdit: (open: boolean) => void;
}) {
  const save = useUpdateNotificationSettings();
  // The page follows the clock while it is open.
  const now = useNow(15_000);
  if (!hours)
    return (
      <Box className="flex flex-col gap-2">
        <SectionHeader
          title="Quiet hours"
          action={(PLATFORM as string) === "web" ? undefined : <Box className="h-7" />}
        />
        <Skeleton
          className={
            (PLATFORM as string) === "web" ? "h-[63px] w-full rounded-2xl! bg-track" : "h-16 w-full rounded-surface"
          }
        />
      </Box>
    );
  // The switch shows its new state at once. After a failed save, the last state comes back.
  const shown = { ...hours, ...(save.isPending ? save.variables.quietHours : {}) };
  const onNow = isInQuietHours(new Date(now), timezone, shown);
  return (
    <>
      <ListSection
        legend="Quiet hours"
        action={
          <Button variant="outline" size="sm" aria-label="Edit quiet hours" onClick={() => onEdit(true)}>
            Edit
          </Button>
        }
        items={[
          {
            id: "quiet-hours",
            media: <Icon as={Moon} className="size-4" />,
            title: `${shown.start} to ${shown.end}`,
            description: `${onNow ? `On now, until ${shown.end}. ` : ""}New items wait in Desk.`,
            actions: (
              <Switch
                aria-label="Quiet hours"
                checked={shown.enabled !== false}
                onCheckedChange={(enabled: boolean) =>
                  saveOrToast({
                    key: "quiet-hours",
                    title: "Couldn’t save",
                    description: () => "Your last choice is back.",
                    save: () => save.mutateAsync({ quietHours: { enabled } }),
                  })
                }
              />
            ),
          },
        ]}
      />
      {editing ? <QuietHoursDialog hours={hours} timezone={timezone} onClose={() => onEdit(false)} /> : null}
    </>
  );
}

/** Mount it only while it is open, so it starts with the saved times. The switch stays as it is. */
function QuietHoursDialog({ hours, timezone, onClose }: { hours: Hours; timezone: string; onClose: () => void }) {
  const save = useUpdateNotificationSettings();
  const [start, setStart] = useState(hours.start);
  const [end, setEnd] = useState(hours.end);
  const same = start === end;
  return (
    <FormDialog
      wide
      unsaved={start !== hours.start || end !== hours.end}
      onClose={onClose}
      title="Quiet hours"
      description="No notifications in this time. New items wait in Desk."
      error={same ? "Select two different times." : save.error ? errorMessage(save.error) : null}
      primaryAction={{
        label: "Save",
        disabled: same,
        loading: save.isPending,
        loadingLabel: "Saving…",
        onAction: () => save.mutate({ quietHours: { start, end } }, { onSuccess: onClose }),
      }}
    >
      <Box className="flex flex-row gap-3">
        <TimeField id="quiet-from" label="From" value={start} onChange={setStart} />
        <TimeField id="quiet-to" label="To" value={end} onChange={setEnd} />
      </Box>
      <Text className="text-sm text-muted-foreground">{`Time zone: ${cityOf(timezone)}. Change it in General.`}</Text>
    </FormDialog>
  );
}

function TimeField({
  id,
  label,
  value,
  onChange,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (time: string) => void;
}) {
  const mobile = usePlatform().kind === "mobile";
  const times = TIMES.includes(value) ? TIMES : [value, ...TIMES];
  return (
    <Box className="min-w-0 flex-1">
      <Field>
        <FieldLabel htmlFor={id}>{label}</FieldLabel>
        <Select value={value} onValueChange={onChange}>
          <SelectTrigger
            id={id}
            aria-label={label}
            className={mobile ? "h-10.5 w-full justify-start gap-2.5 rounded-surface bg-card px-3.5" : "w-full"}
          >
            <Icon as={Clock} className="size-4" />
            <SelectValue>{value}</SelectValue>
          </SelectTrigger>
          <SelectContent position="popper" className="max-h-64">
            {times.map((time) => (
              <SelectItem key={time} value={time}>
                {time}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Field>
    </Box>
  );
}

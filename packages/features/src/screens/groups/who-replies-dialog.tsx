import { useUpdateGroup } from "@duckbot/data";
import type { GroupView, ResponderMode } from "@duckbot/domain";
import { ActionDialog, Box, FilterSelect, Label, RadioGroup, RadioGroupItem, Text } from "@duckbot/ui";
import { useState } from "react";
import { errorMessage } from "../settings/parts";

const MODES: ReadonlyArray<{ value: ResponderMode; label: string; description: string }> = [
  { value: "lead", label: "Lead", description: "The lead Bot selects who replies." },
  { value: "auto", label: "Auto", description: "Duck Bot selects who replies." },
  { value: "all", label: "All", description: "Each Bot replies once." },
  { value: "mention", label: "Mention", description: "Only the Bots that you mention reply." },
];

/** The server accepts 1 to 20. */
const LIMITS = Array.from({ length: 20 }, (_, i) => ({
  value: String(i + 1),
  label: i === 0 ? "1 round" : `${i + 1} rounds`,
}));

/**
 * `Who replies` of a Group (Figma D0704G): the Responder Mode and the Round Limit, saved together.
 * Mount it only while it is open, so it starts with the saved values.
 */
export function WhoRepliesDialog({
  group,
  onClose,
}: {
  group: Pick<GroupView, "id" | "responderMode" | "roundLimit">;
  onClose: () => void;
}) {
  const update = useUpdateGroup(group.id);
  const [mode, setMode] = useState(group.responderMode);
  const [limit, setLimit] = useState(String(group.roundLimit));
  return (
    <ActionDialog
      open
      onOpenChange={(open) => (open ? undefined : onClose())}
      title="Who replies"
      error={update.error ? errorMessage(update.error) : null}
      primaryAction={{
        label: "Save",
        loading: update.isPending,
        loadingLabel: "Saving…",
        onAction: () => update.mutate({ responderMode: mode, roundLimit: Number(limit) }, { onSuccess: onClose }),
      }}
    >
      <RadioGroup
        value={mode}
        onValueChange={(v: string) => setMode(v as ResponderMode)}
        aria-label="Who replies"
        className="gap-3"
      >
        {MODES.map((m) => (
          <Box key={m.value} className="flex flex-row items-start gap-3">
            <RadioGroupItem id={`mode-${m.value}`} value={m.value} aria-label={m.label} className="mt-0.5" />
            <Box className="flex min-w-0 flex-1 flex-col gap-1">
              <Label htmlFor={`mode-${m.value}`}>{m.label}</Label>
              <Text className="text-sm text-muted-foreground">{m.description}</Text>
            </Box>
          </Box>
        ))}
      </RadioGroup>
      <Box className="flex flex-row items-center justify-between gap-3">
        <Text className="text-sm text-muted-foreground">Round limit</Text>
        <FilterSelect label="Round limit" options={LIMITS} value={limit} onValueChange={setLimit} />
      </Box>
    </ActionDialog>
  );
}

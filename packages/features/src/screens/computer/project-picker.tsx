import { useComputers, useUpdateBotSettings } from "@duckbot/data";
import { Box, Button, Text } from "@duckbot/ui";
import { useState } from "react";
import { useBridge, displayPath } from "./bridge";

interface Props {
  bot: string;
  desktopId?: string | null;
  /** The Model Slot selected `desktopId`, so `Remember for this Bot` keeps `Runs on` as it is. */
  slotDesktop?: boolean;
  codex: boolean;
  onCancel: () => void;
  onSend: (project?: { desktopId: string; folder: string; readOnly: boolean }) => void;
}
export function ProjectPicker({ bot, desktopId, slotDesktop, codex, onCancel, onSend }: Props) {
  const local = useBridge();
  const computers = useComputers();
  const save = useUpdateBotSettings(bot);
  const [remember, setRemember] = useState(false);
  const [readOnly, setReadOnly] = useState(false);
  const [busy, setBusy] = useState(false);
  const [opening, setOpening] = useState<string | null>(null);
  const [error, setError] = useState(false);
  const desktop = computers.data?.desktops.find((d) => (desktopId ? d.id === desktopId : d.presence === "online"));
  async function choose(path?: string) {
    if (!desktop || busy) return;
    setBusy(true);
    setOpening(path ?? null);
    setError(false);
    try {
      const folder = path ?? (await local?.bridge.addFolder())?.path;
      if (!folder) return;
      if (!path) await computers.refetch();
      if (remember)
        await save.mutateAsync(
          slotDesktop
            ? { projectFolder: { desktopId: desktop.id, folder } }
            : { desktopId: desktop.id, workingFolder: folder },
        );
      onSend({ desktopId: desktop.id, folder, readOnly });
    } catch {
      setError(true);
    } finally {
      setBusy(false);
      setOpening(null);
    }
  }
  return (
    <Box className="flex max-h-72 flex-col gap-2 overflow-y-auto rounded-xl border bg-background p-3">
      <Text className="text-sm font-medium">Choose a project</Text>
      <Text className="text-sm text-muted-foreground">
        {desktop?.name} · {readOnly ? "Read files without edits." : "Edits use a separate Git branch."}
      </Text>
      {desktop?.folders.map((f) => (
        <Button
          key={f.path}
          size="sm"
          variant="outline"
          disabled={busy}
          loading={opening === f.path}
          loadingLabel="Opening…"
          onClick={() => void choose(f.path)}
        >
          {displayPath(f.path)}
        </Button>
      ))}
      {desktop && local?.status?.desktopId === desktop.id ? (
        <Button size="sm" variant="outline" disabled={busy} onClick={() => void choose()}>
          Choose another folder
        </Button>
      ) : !desktop?.folders.length ? (
        <Text className="text-sm">Allow folders in Desktop settings on this Computer.</Text>
      ) : null}
      <Box className="flex flex-row flex-wrap gap-2">
        {codex ? (
          <Button
            size="sm"
            variant="outline"
            aria-pressed={readOnly}
            onClick={() => {
              setReadOnly(!readOnly);
              setRemember(false);
            }}
          >
            Read only
          </Button>
        ) : null}
        {!readOnly ? (
          <Button size="sm" variant="outline" aria-pressed={remember} onClick={() => setRemember(!remember)}>
            Remember for this Bot
          </Button>
        ) : null}
        <Button size="sm" variant="ghost" disabled={busy} onClick={onCancel}>
          Cancel
        </Button>
        <Button
          size="sm"
          variant="ghost"
          disabled={busy}
          onClick={() => onSend(desktop ? { desktopId: desktop.id, folder: "", readOnly: false } : undefined)}
        >
          Continue without a project
        </Button>
      </Box>
      {error ? <Text className="text-sm text-destructive">Check folder access and try again.</Text> : null}
    </Box>
  );
}

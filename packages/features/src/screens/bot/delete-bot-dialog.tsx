import { useDeleteBot, useExportBot, usePlatform, useRefreshBots, useRoutines, useWork } from "@duckbot/data";
import type { Bot } from "@duckbot/domain";
import {
  ActionDialog,
  Box,
  DuckAvatar,
  Icon,
  ListCard,
  ListRow,
  PLATFORM,
  SectionHeader,
  Text,
  toast,
} from "@duckbot/ui";
import { useQueryClient } from "@tanstack/react-query";
import { Hash, MessageSquare, Repeat, SquareTerminal, Terminal } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useUserText } from "../../app/config";
import { tellSaved } from "../../app/saved";
import { saveExport } from "../memory/memory-views";

const WORK_REFRESH_MS = 5000;

/**
 * Delete Bot (Figma 12.12 J27, J28, J28B): what goes away, what stays, and `Download first`. It says that the Bot is
 * deleted only after the server confirms the complete deletion. After a failure it stays open with `Try again`.
 */
export function DeleteBotDialog({
  bot,
  open: asked,
  onClose,
  onDeleted,
}: {
  /** `undefined`: the list does not have this Bot, for example because its deletion started. */
  bot: Bot | undefined;
  open: boolean;
  onClose: () => void;
  onDeleted: () => void;
}) {
  const [last, setLast] = useState(bot);
  if (bot && bot !== last) setLast(bot);
  // After the panel. If both drawers open at once from a link, Escape goes to the wrong one.
  const [ready, setReady] = useState(false);
  useEffect(() => setReady(true), []);

  const qc = useQueryClient();
  const text = useUserText();
  const refreshBots = useRefreshBots();
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const deletion = useDeleteBot({
    onDone: (status, { slug, name }) => {
      if (status === "deleting") {
        if (!mounted.current) toast.error(`${name} is not fully deleted yet. Duck Bot tries again.`);
        return;
      }
      // A new Bot can get the same address. It must not show this text.
      text.forget(`bot.${slug}`);
      qc.removeQueries({ queryKey: ["bot-draft", slug] });
      toast(`${name} is deleted`);
      if (mounted.current) onDeleted();
    },
    onFailed: ({ name }) => {
      if (!mounted.current) toast.error(`Could not confirm that ${name} is deleted.`);
    },
  });
  const download = useExportBot();
  const platform = usePlatform();
  const [saveFailed, setSaveFailed] = useState(false);

  // `Try again` is for the Bot of the first request, also when a new Bot has the same address now.
  const target = deletion.variables ?? last;
  /** The server started, and it did not finish. */
  const unfinished = deletion.data?.status === "deleting";
  const open = ready && (asked || !deletion.isIdle) && deletion.data?.status !== "deleted";
  const live = open && deletion.isIdle;
  const slug = target?.slug ?? "";
  const work = useWork(slug, { enabled: live && slug !== "", refreshMs: WORK_REFRESH_MS });
  const routines = useRoutines({ bot: slug }, { enabled: live && slug !== "" });

  if (!target || last?.role === "chief-of-staff") return null;

  const { name } = target;
  const active = work.data ?? [];
  const working = active.length > 0;
  const count = routines.data?.routines.length;

  const close = () => {
    deletion.reset();
    setSaveFailed(false);
    onClose();
    if (unfinished) refreshBots();
  };
  const save = async () => {
    setSaveFailed(false);
    try {
      const file = await download.mutateAsync(slug);
      // `saveFile` gives false when the User closes the share sheet.
      if (platform.saveFile) {
        if ((await platform.saveFile(file)) && platform.kind === "desktop") tellSaved(platform.kind);
      } else if (!saveExport(platform, file)) setSaveFailed(true);
    } catch {
      setSaveFailed(true);
    }
  };
  const error = unfinished
    ? "Some data is not deleted yet. Duck Bot continues by itself, or you can try again."
    : deletion.isError
      ? "Could not confirm the deletion. Try again."
      : saveFailed
        ? "Could not save the file. Try again."
        : null;

  return (
    <ActionDialog
      danger
      wide
      open={open}
      onOpenChange={(next) => (next ? undefined : close())}
      media={
        <DuckAvatar character={last?.character ?? "chief-of-staff"} size={(PLATFORM as string) === "web" ? 48 : 40} />
      }
      title={working ? `${name} is working` : `Delete ${name}?`}
      description={working ? "Deleting stops it. You can't undo this." : "You can't undo this."}
      error={deletion.isPending ? null : error}
      primaryAction={{
        label: unfinished || deletion.isError ? "Try again" : working ? "Stop and delete" : "Delete Bot",
        // First the User must see if a Run is active. Offline, this answer does not come.
        disabled: download.isPending || (live && work.isPending && !work.isPaused),
        loading: deletion.isPending,
        loadingLabel: "Deleting…",
        onAction: () => deletion.mutate({ id: target.id, slug, name }),
      }}
      secondaryAction={
        unfinished
          ? { label: "Close", disabled: deletion.isPending, onAction: close }
          : {
              label: "Download first",
              disabled: deletion.isPending,
              loading: download.isPending,
              loadingLabel: "Downloading…",
              onAction: () => void save(),
            }
      }
    >
      <Box className="flex flex-col gap-2">
        <SectionHeader title="What goes away" />
        <ListCard className={(PLATFORM as string) === "web" ? "[&_[data-slot=item]]:min-h-[50px]" : undefined}>
          {active.map((w) => (
            <ListRow
              key={w.runId}
              media={<Icon as={(PLATFORM as string) === "web" ? Terminal : SquareTerminal} className="size-4" />}
              title={w.title}
              value="Stops now"
            />
          ))}
          <ListRow media={<Icon as={MessageSquare} className="size-4" />} title="Chats and Memory" />
          {count === 0 ? null : (
            <ListRow
              media={<Icon as={Repeat} className="size-4" />}
              title={count === undefined ? "Its Routines" : `${count} ${count === 1 ? "Routine" : "Routines"}`}
            />
          )}
          <ListRow media={<Icon as={Hash} className="size-4" />} title="Its place in Groups and Channels" />
        </ListCard>
      </Box>
      <Text className="text-sm text-muted-foreground">
        Messages in Groups and Channels stay. So does work in your apps and on your computers.
      </Text>
    </ActionDialog>
  );
}

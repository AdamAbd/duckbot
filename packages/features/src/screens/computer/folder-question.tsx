import { useComputers, useMe, type DesktopBridge } from "@duckbot/data";
import type { FolderRequest } from "@duckbot/domain";
import { ActionDialog, Box, Text, Icon } from "@duckbot/ui";
import { Folder } from "lucide-react";
import { useState } from "react";
import { dayKey, hm, shortDay, useNow } from "../desk/shared";
import { useBridge } from "./bridge";

export function DesktopFolderQuestion() {
  const local = useBridge();
  const user = useMe().data?.user;
  const id = local?.status?.desktopId;
  const question = local?.status?.folderRequest;
  return user && local && id && question && local.bridge.answerFolder ? (
    <Question
      key={user.id + question.id}
      zone={user.timezone ?? "UTC"}
      bridge={local.bridge}
      desktopId={id}
      request={question}
    />
  ) : null;
}

function Question({
  zone,
  bridge,
  desktopId,
  request,
}: {
  zone: string;
  bridge: DesktopBridge;
  desktopId: string;
  request: FolderRequest;
}) {
  // A different signed-in account cannot see the request of this Pairing.
  const { data } = useComputers({ refreshMs: 5000 });
  const pending = data?.desktops.find((d) => d.id === desktopId)?.folderRequest;
  const now = useNow(60_000);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!pending || pending.id !== request.id || pending.expired || pending.failed) return null;
  const answer = (allow: boolean) => {
    if (busy) return;
    setBusy(true);
    void bridge.answerFolder!(desktopId, request.id, allow).catch(() => {
      setError("Check the folder request again.");
      setBusy(false);
    });
  };
  const source = { web: "web browser", desktop: "Desktop", mobile: "phone" }[request.surface];
  return (
    <ActionDialog
      open
      wide
      title="Allow this folder?"
      description={"Asked from your " + source + ", " + askedAt(request.createdAt, now, zone) + "."}
      onOpenChange={(open) => {
        if (!open) answer(false);
      }}
      error={error}
      primaryAction={{ label: "Allow", loading: busy, loadingLabel: "Checking…", onAction: () => answer(true) }}
      secondaryAction={{ label: "Not now", disabled: busy, onAction: () => answer(false) }}
    >
      <Box className="flex flex-row items-center gap-3 rounded-xl border border-border p-3">
        <Icon as={Folder} className="size-4" />
        <Box className="flex min-w-0 flex-1 flex-col gap-1">
          <Text className="whitespace-pre-wrap break-all text-sm font-medium">{request.path}</Text>
          <Text className="text-sm text-muted-foreground">Bots can read and change files in it.</Text>
        </Box>
      </Box>
    </ActionDialog>
  );
}

function askedAt(createdAt: number, now: number, zone: string) {
  const minutes = Math.floor((now - createdAt) / 60_000);
  if (minutes < 1) return "just now";
  if (minutes === 1) return "1 minute ago";
  if (minutes < 60) return `${minutes} minutes ago`;
  const at = new Date(createdAt);
  return `${shortDay(dayKey(at, zone))} · ${hm(at, zone)}`;
}

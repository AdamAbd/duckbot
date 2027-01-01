import { useApiClient, usePlatform, useChangeDataDownload, useDataDownload } from "@duckbot/data";
import { ActionDialog, Box, Icon, Progress, Spinner, Text, type DialogAction } from "@duckbot/ui";
import { Brain, ListChecks, MessageSquare } from "lucide-react";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { dayOf } from "../../../app/account-deletion";
import { useFeaturesConfig } from "../../../app/config";
import { useConfirmIdentity } from "../confirm-identity";
import { errorMessage, failedToLoad, showError } from "../parts";
import type { SettingsParams } from "../settings-tab";

/** Web: the browser saves the file by itself, so its size does not matter. The server gives the name. */
export function saveFromAddress(url: string): void {
  const link = document.createElement("a");
  link.href = url;
  link.download = "";
  link.click();
}

const CONTENT = [
  { icon: MessageSquare, label: "Chats and files" },
  { icon: Brain, label: "Memory" },
  { icon: ListChecks, label: "Tasks and Routines" },
];

/**
 * Settings → Account → `Download your data` (Figma 09.09 G61 to G63, 09.12 M77 and M78). The server does the work, so
 * the User can close it. When the file is ready or the work fails, the dialog closes and the Toast tells the result
 * (`DataDownloadWatch`): a new button never comes below the pointer.
 */
export function DataDownloadDialog({
  params,
  clear,
  onClose,
}: {
  params: SettingsParams;
  /** Removes the parameters of the return from `Confirm it's you`. */
  clear: () => void;
  onClose: () => void;
}) {
  const api = useApiClient();
  const desktop = usePlatform().kind === "desktop";
  const { openWebAccount } = useFeaturesConfig();
  const state = useDataDownload();
  const { start, stop } = useChangeDataDownload();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // The data from an earlier visit can be old, and its buttons would change.
  const data = state.isFetchedAfterMount ? state.data : undefined;
  const confirm = useConfirmIdentity({
    page: "settings=account&data=download",
    params,
    ready: data !== undefined,
    clear,
    resume: (action) => {
      if (action === "prepare") void prepare();
      else if (action === "download") download();
    },
  });

  const close = useEffectEvent(onClose);
  const worked = useRef(false);
  const status = data?.status;
  useEffect(() => {
    if (status === "preparing") worked.current = true;
    else if (status && worked.current) close();
  }, [status]);

  const attempt = async (work: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await work();
    } catch (problem) {
      setError(errorMessage(problem));
    }
    setBusy(false);
  };
  const prepare = () => attempt(() => confirm.run("prepare", start));
  const download = () => {
    if (data?.status !== "ready") return;
    const url = api.dataDownloadUrl(data.id);
    // The apps cannot save a file of this size, so the browser does it.
    if (openWebAccount) void openWebAccount("download").catch(showError);
    else void confirm.check("download", () => saveFromAddress(url));
  };

  const dialog = (() => {
    if (!data)
      return failedToLoad(state)
        ? {
            title: "Download your data",
            error: "Couldn't load it. Check your connection.",
            primaryAction: { label: "Try again", onAction: () => void state.refetch() },
          }
        : { title: "Download your data", children: <Spinner /> };
    if (data.status === "preparing")
      return {
        title: "Preparing your file",
        description: "You can close this. We tell you in Desk when it’s ready.",
        children: <Progress value={data.progress} aria-label="Progress" className="h-2" />,
        primaryAction: { label: "Close", onAction: onClose },
        secondaryAction: {
          label: "Stop",
          loading: busy,
          loadingLabel: "Stopping…",
          onAction: () => void attempt(() => stop(data.id)),
        },
      };
    const start: DialogAction = {
      label: data.status === "ready" ? "Prepare a new file" : "Prepare file",
      loading: busy,
      loadingLabel: "Starting…",
      onAction: () => void prepare(),
    };
    if (data.status === "ready")
      return {
        title: "Your file is ready",
        description: `You can download it until ${dayOf(data.expiresAt)}.`,
        primaryAction: {
          label: openWebAccount ? "Download on web" : "Download",
          disabled: busy,
          loading: confirm.checking === "download",
          loadingLabel: "Opening…",
          onAction: download,
        },
        secondaryAction: start,
      };
    return {
      title: "Download your data",
      description: "You get one ZIP file.",
      ...(data.status === "failed" ? { error: "The last file could not be prepared. Try again." } : {}),
      children: (
        <Box className={desktop ? "flex flex-col gap-3" : "flex flex-col gap-4"}>
          {CONTENT.map(({ icon, label }) => (
            <Box key={label} className="flex flex-row items-center gap-3">
              <Icon as={icon} className={desktop ? "size-4 text-muted-foreground" : "size-4"} />
              <Text className="text-sm">{label}</Text>
            </Box>
          ))}
          <Text className="text-sm text-muted-foreground">Secrets are never in the file.</Text>
        </Box>
      ),
      primaryAction: start,
    };
  })();

  return (
    <>
      <ActionDialog
        wide={!desktop}
        open={!confirm.asking}
        onOpenChange={(open) => (open ? undefined : onClose())}
        {...dialog}
        {...(error ? { error } : {})}
      />
      {confirm.dialog}
    </>
  );
}

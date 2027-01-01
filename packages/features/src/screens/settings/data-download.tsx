import { ApiError, CONFIRM_SIGN_IN, queryKeys, useApiClient, useDataDownload, usePlatform } from "@duckbot/data";
import type { DataDownload } from "@duckbot/domain";
import { toast } from "@duckbot/ui";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { useFeaturesConfig } from "../../app/config";
import { useOverlayNavigation } from "./navigation";
import { saveFromAddress } from "./pages/data-download";
import { showError } from "./parts";
import { settingsParams } from "./settings-route";
import { useCached } from "./settings-tab";

/** `Download` and `Try again` outside Settings, for the Toast and the Desk card. */
export function useDataDownloadActions() {
  const api = useApiClient();
  const qc = useQueryClient();
  const nav = useOverlayNavigation();
  const { openWebAccount } = useFeaturesConfig();
  const openDialog = () => nav.setParams(settingsParams("account", { data: "download" }), { hash: null });
  const download = async (id: string) => {
    if (openWebAccount) return openWebAccount("download").catch(showError);
    try {
      const file = await api.getDataDownload();
      if (file.status !== "ready" || file.id !== id) {
        void qc.invalidateQueries({ queryKey: queryKeys.allDesk });
        toast.error("This file is no longer available.", { description: "Prepare a new one in Settings." });
        return;
      }
      await api.checkSignIn();
      saveFromAddress(api.dataDownloadUrl(id));
    } catch (error) {
      // The dialog has `Confirm it's you`.
      if (error instanceof ApiError && error.details.reason === CONFIRM_SIGN_IN) openDialog();
      else showError(error);
    }
  };
  return { download, openDialog };
}

/** The download that this device waits for. It stays after the app closes. */
const WATCH_KEY = "duckbot.dataDownload";

/** One Toast with the result, on each device that saw the preparation. Desk has the same result for all devices. */
export function DataDownloadWatch() {
  const { storage } = useFeaturesConfig();
  const platform = usePlatform().kind;
  const readyToast = platform === "desktop" ? toast : toast.success;
  // The native Toast store outlives the signed-in screen.
  useEffect(() => {
    if (platform === "mobile") return () => void toast.dismiss("data-download");
  }, [platform]);
  const [id, setId] = useState(() => storage.get(WATCH_KEY));
  const seen = useCached<DataDownload>(queryKeys.dataDownload);
  const preparing = seen?.status === "preparing" ? seen.id : null;
  if (preparing && preparing !== id) setId(preparing);
  useEffect(() => {
    if (preparing) storage.set(WATCH_KEY, preparing);
  }, [preparing, storage]);

  const { data } = useDataDownload({ enabled: id !== null });
  // The User can press the Toast later, on a different page.
  const actions = useRef<ReturnType<typeof useDataDownloadActions>>(null);
  const current = useDataDownloadActions();
  useEffect(() => void (actions.current = current));
  const finish = useEffectEvent((result: DataDownload) => {
    // Another window of this browser showed it.
    const first = storage.get(WATCH_KEY) === id;
    if (first) storage.set(WATCH_KEY, "");
    setId(null);
    if (!first || !("id" in result) || result.id !== id) return;
    if (result.status === "ready")
      readyToast("Your file is ready", {
        id: "data-download",
        description: "You can download it for 7 days.",
        duration: Infinity,
        action: { label: "Download", onClick: () => void actions.current?.download(result.id) },
      });
    else
      toast.error("Could not prepare your file", {
        id: "data-download",
        duration: Infinity,
        action: { label: "Try again", onClick: () => actions.current?.openDialog() },
      });
  });
  useEffect(() => {
    if (id !== null && data && data.status !== "preparing") finish(data);
  }, [id, data]);
  return null;
}

import { queryKeys, useApiClient, useMe, usePlatform } from "@duckbot/data";
import { toast } from "@duckbot/ui";
import { useQueryClient } from "@tanstack/react-query";
import { AppState } from "react-native";
import { router } from "expo-router";
import { useEffect } from "react";
import { onPushAction, setPushBots } from "./push";
import { answerFromPush, pushTarget } from "./push-actions";

/** Registers this phone for push after sign-in and routes notification taps and actions. */
export function PushBridge() {
  const api = useApiClient();
  const me = useMe();
  const qc = useQueryClient();
  const userId = me.data?.user.id;
  const { phonePush } = usePlatform();

  useEffect(() => {
    setPushBots(me.data?.bots ?? []);
    return () => setPushBots([]);
  }, [me.data?.bots]);

  useEffect(() => {
    if (!userId) return;
    void phonePush?.(api, "sync").catch(() => {});
    const listener = AppState.addEventListener("change", (state) => {
      if (state !== "active") return;
      void qc.invalidateQueries({ queryKey: ["sign-in-methods", userId] });
      // The User can allow notifications in the phone settings and come back.
      void phonePush?.(api, "sync").catch(() => {});
    });
    return () => listener.remove();
  }, [api, phonePush, qc, userId]);

  useEffect(
    () =>
      onPushAction((action) => {
        if (action.action === "open") {
          if (action.data.deskItemId) void qc.invalidateQueries({ queryKey: queryKeys.desk() });
          router.push(pushTarget(action.data) as never);
          return;
        }
        void answerFromPush(api, action)
          .then((result) => {
            if (result === "open") router.push(pushTarget(action.data) as never);
            else if (result === "stale") toast("That request was already answered.");
            else if (result === "done") toast(action.action === "approve" ? "Approved" : "Denied");
            void qc.invalidateQueries();
          })
          .catch(() => toast.error("Couldn't answer. Open Desk to try again."));
      }),
    [api, qc],
  );
  return null;
}

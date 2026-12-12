import { useApiClient, useMe } from "@duckbot/data";
import { toast } from "@duckbot/ui";
import { useQueryClient } from "@tanstack/react-query";
import { router } from "expo-router";
import { useEffect, useRef } from "react";
import Constants from "expo-constants";
import { onPushAction, registerPush } from "./push";
import { answerFromPush, pushTarget } from "./push-actions";

/** Registers this phone for push after sign-in and routes notification taps and actions. */
export function PushBridge() {
  const api = useApiClient();
  const me = useMe();
  const qc = useQueryClient();
  const userId = me.data?.user.id;
  const registered = useRef<string | null>(null);

  useEffect(() => {
    if (!userId || registered.current === userId) return;
    registered.current = userId;
    void registerPush().then((reg) => {
      if (!reg) return;
      void api
        .registerDevice({
          platform: reg.platform,
          token: reg.token,
          appVersion: Constants.expoConfig?.version ?? "0.0.0",
        })
        .catch(() => {
          registered.current = null;
        });
    });
  }, [api, userId]);

  useEffect(
    () =>
      onPushAction((action) => {
        if (action.action === "open") {
          router.push(pushTarget(action.data) as never);
          return;
        }
        void answerFromPush(api, action)
          .then((result) => {
            if (result === "stale") toast("That request was already answered.");
            else if (result === "done") toast(action.action === "approve" ? "Approved" : "Denied");
            void qc.invalidateQueries();
          })
          .catch(() => toast.error("Couldn't answer. Open Desk to try again."));
      }),
    [api, qc],
  );
  return null;
}

import { queryKeys, useApiClient, useMe, usePlatform } from "@duckbot/data";
import { toast } from "@duckbot/ui";
import { focusManager, onlineManager, useQueryClient } from "@tanstack/react-query";
import { phonePushRefresh } from "./phone-push";
import { router } from "expo-router";
import { useEffect, useLayoutEffect } from "react";
import { onPushAction, setPushBots, watchDeskNotifications } from "./push";
import { answerFromPush, pushTarget } from "./push-actions";

/** Registers this phone for push after sign-in and routes notification taps and actions. */
export function PushBridge({ active, since }: { active: () => boolean; since: number }) {
  const api = useApiClient();
  const me = useMe();
  const qc = useQueryClient();
  const userId = me.data?.user.id;
  const { phonePush } = usePlatform();

  // Subscribe before the tab bar starts its first Desk load.
  useLayoutEffect(() => {
    if (userId) return watchDeskNotifications(qc, userId, active, since);
  }, [qc, userId, active, since]);

  useEffect(() => {
    setPushBots(me.data?.bots ?? []);
    return () => setPushBots([]);
  }, [me.data?.bots]);

  useEffect(() => {
    if (!userId || !phonePush) return;
    const refresh = phonePushRefresh(() => phonePush(api, "sync"));
    const sync = () => {
      if (focusManager.isFocused() && onlineManager.isOnline()) void refresh().catch(() => {});
    };
    sync();
    const focus = focusManager.subscribe(sync);
    const network = onlineManager.subscribe(sync);
    return () => {
      focus();
      network();
    };
  }, [api, phonePush, userId]);

  useEffect(
    () =>
      onPushAction((action) => {
        if (!active()) return;
        if (action.action === "open") {
          if (action.data.deskItemId) void qc.invalidateQueries({ queryKey: queryKeys.desk() });
          router.push(pushTarget(action.data) as never);
          return;
        }
        void answerFromPush(api, action)
          .then((result) => {
            if (!active()) return;
            if (result === "open") router.push(pushTarget(action.data) as never);
            else if (result === "stale") toast("That request was already answered.");
            else if (result === "done") toast(action.action === "approve" ? "Approved" : "Denied");
            void qc.invalidateQueries();
          })
          .catch(() => active() && toast.error("Couldn't answer. Open Desk to try again."));
      }, since),
    [api, qc, active, since],
  );
  return null;
}

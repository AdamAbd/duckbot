import { useApiClient, useDesktopDesk, useMe, usePlatform, type BridgeStatus } from "@duckbot/data";
import { DESKTOP_CHECK_MS, TEST_NOTIFICATION, desktopAlert, type DeskItem } from "@duckbot/domain";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { useFeaturesConfig } from "./config";
import { syncDesktop } from "./device-switch";
import type { UiStorage } from "./user-text";

/** The items that this Desktop showed, newest last. The windows of the app share it. */
const SHOWN_KEY = "duckbot.desktopAlerts";
const SHOWN_LIMIT = 100;

/** False: another window showed this item. */
function claim(storage: UiStorage, id: string): boolean {
  const shown = (storage.get(SHOWN_KEY) ?? "").split(",").filter(Boolean);
  if (shown.includes(id)) return false;
  storage.set(SHOWN_KEY, [...shown, id].slice(-SHOWN_LIMIT).join(","));
  return true;
}

/**
 * The alerts of the Desktop app, on every page (M43). Desk is the only source, so one item gives one alert, with
 * or without an open chat. `Run started` is not here: the Rust side always shows it.
 */
export function DesktopAlerts() {
  const { kind } = usePlatform();
  const userId = useMe().data?.user.id;
  return kind === "desktop" && userId ? <DeskWatcher key={userId} /> : null;
}

function DeskWatcher() {
  const api = useApiClient();
  const platform = usePlatform();
  const { storage } = useFeaturesConfig();
  const { bridge } = platform;
  const [connection, setConnection] = useState<string | null | undefined>(bridge?.onDesk ? undefined : null);
  const [online, setOnline] = useState(false);
  const { data, dataUpdatedAt, refresh: refreshDesk } = useDesktopDesk(connection, online);
  const refresh = useEffectEvent(refreshDesk);
  const [retry, setRetry] = useState(false);
  useEffect(() => {
    if (!retry || !data?.live || !online) return;
    const timer = setTimeout(() => refresh(), DESKTOP_CHECK_MS);
    return () => clearTimeout(timer);
  }, [retry, data?.live, online]);

  useEffect(() => {
    if (!bridge?.onDesk) return;
    let stopped = false;
    let changed = false;
    const listeners: Array<() => void> = [];
    const status = ({ connection: state }: BridgeStatus) => {
      if (stopped) return;
      const key = state.state === "online" ? state.deskConnection : null;
      setOnline(!!key);
      // Keep the query on disconnect. The fallback starts after 30 seconds.
      setConnection((previous) => key ?? previous ?? null);
    };
    const listen = async () => {
      const offDesk = await bridge.onDesk!(() => {
        if (!stopped) refresh();
      });
      if (stopped) return offDesk();
      listeners.push(offDesk);
      const offStatus = await bridge.onStatus((value) => {
        changed = true;
        status(value);
      });
      if (stopped) return offStatus();
      listeners.push(offStatus);
      const initial = await bridge.status();
      if (!changed) status(initial);
    };
    void listen().catch(() => {
      if (!stopped && !changed) setConnection(null);
    });
    return () => {
      stopped = true;
      for (const off of listeners) off();
    };
  }, [bridge]);
  const startedAt = useRef(Date.now());
  /** `since`: the list has only the newest results, so an old one can come back into it. */
  const known = useRef<{ ids: Set<string>; quiet: Set<string>; since: string }>(null);

  const alert = async (items: DeskItem[]) => {
    // Another Surface can change the choice or turn this Desktop off, so ask before each alert.
    const [settings, on, bots] = await Promise.all([
      api.getNotificationSettings(),
      syncDesktop(api, storage),
      api.listBots().catch(() => []),
    ]);
    // The server marks an item from the quiet hours. This stops an item from just before them.
    if (!on || settings.quietNow) return;
    for (const item of items) {
      const { name, slug } = bots.find((b) => b.id === item.botId) ?? { name: "Your Bot", slug: "" };
      const text = desktopAlert(item, settings, { name, slug });
      if (!text || !claim(storage, item.id)) continue;
      void platform
        .notify({
          title: text.title,
          body: text.body,
          deskItemId: item.id,
          ...(text.approve && slug ? { approval: { deskItemId: item.id, bot: slug } } : {}),
        })
        .catch(() => undefined);
    }
  };

  const check = useEffectEvent(() => {
    if (!data) return;
    setRetry(false);
    const all = [...data.needsYou, ...data.doneWhileAway];
    // The User saw these in the open chat or Channel. A later reply in the same Thread can still give an alert.
    const items = all.filter((i) => !i.meta["quiet"]);
    if (!known.current) {
      // What waited before the start is on Desk and in the badge of the sidebar.
      // The first load can be late, for example without a network: an item from after the start is new.
      const old = items.filter((i) => Date.parse(i.createdAt) <= startedAt.current);
      const since = old.reduce((last, i) => (i.updatedAt > last ? i.updatedAt : last), "");
      known.current = { ids: new Set(old.map((i) => i.id)), quiet: new Set(), since };
    }
    const { ids, quiet, since } = known.current;
    for (const i of all) if (i.meta["quiet"]) quiet.add(i.id);
    const added = items.filter((i) => !ids.has(i.id) && (i.createdAt >= since || quiet.has(i.id)));
    if (added.length === 0) return;
    for (const { id } of added) ids.add(id);
    // Without the choice of the User and the switch, there is no alert. The next check tries again.
    void alert(added).catch(() => {
      added.forEach(({ id }) => ids.delete(id));
      setRetry(true);
    });
  });
  const tests = data?.tests?.join();
  // `Send a test` from each device. The server knows that this Desktop is on, and it sends a test in the quiet hours too.
  useEffect(() => {
    for (const id of tests?.split(",") ?? [])
      if (claim(storage, id)) void platform.notify(TEST_NOTIFICATION).catch(() => undefined);
  }, [tests, storage, platform]);
  // `dataUpdatedAt` changes with each answer, also when Desk is the same.
  useEffect(() => check(), [dataUpdatedAt]);
  return null;
}

import { useSyncExternalStore } from "react";
import { useFeaturesConfig, type FeaturesConfig } from "../../app/config";
import { newId } from "./bot-socket";

/**
 * User messages of one Group, Channel, or Thread that the server did not confirm yet. The list is
 * outside React and in app storage: a message is not lost when the User opens another page before
 * the answer. On web and Desktop it also stays after the app closes (mobile keeps drafts in memory
 * only). Each message keeps its idempotency key, so a retry after a
 * lost answer creates no second message.
 */
export interface OutboxItem {
  key: string;
  /** Composer Markdown, to put the text back as the User wrote it. */
  markdown: string;
  /** Text that goes to the server. */
  text: string;
  status: "sending" | "failed";
  error?: unknown;
}

type Unsent = Pick<OutboxItem, "markdown" | "text">;
type SavedItem = Unsent & Pick<OutboxItem, "key">;
type Storage = NonNullable<FeaturesConfig["storage"]>;
export type Deliver = (text: string, idempotencyKey: string) => Promise<unknown>;

export class Outbox {
  private items: readonly OutboxItem[];
  private readonly listeners = new Set<() => void>();
  private readonly failedListeners = new Set<(item: OutboxItem) => void>();

  constructor(
    private readonly storage: Storage,
    private readonly storageKey: string,
  ) {
    // The app closed before the answer: show these messages as failed.
    this.items = load(storage.get(storageKey)).map((item) => ({ ...item, status: "failed" }));
  }

  readonly getItems = () => this.items;

  readonly subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };

  readonly onFailed = (listener: (item: OutboxItem) => void) => {
    this.failedListeners.add(listener);
    return () => void this.failedListeners.delete(listener);
  };

  /** `key`: the message had this key before and its text is the same again. */
  send({ markdown, text, key = newId("msg") }: Unsent & { key?: string }, deliver: Deliver): void {
    const item: OutboxItem = { key, markdown, text, status: "sending" };
    this.update([...this.items, item]);
    this.save((saved) => [...saved, { key, markdown, text }]);
    void this.run(item, deliver);
  }

  /** Send a failed message again with the same key. A second call while it sends does nothing. */
  retry(key: string, deliver: Deliver): void {
    const failed = this.items.find((i) => i.key === key && i.status === "failed");
    if (!failed) return;
    const item: OutboxItem = { ...failed, status: "sending", error: undefined };
    this.update(this.items.map((i) => (i.key === key ? item : i)));
    void this.run(item, deliver);
  }

  remove(key: string): void {
    this.update(this.items.filter((i) => i.key !== key));
    this.save((saved) => saved.filter((i) => i.key !== key));
  }

  private async run(item: OutboxItem, deliver: Deliver): Promise<void> {
    try {
      await deliver(item.text, item.key);
      this.remove(item.key);
    } catch (error) {
      const failed: OutboxItem = { ...item, status: "failed", error };
      this.update(this.items.map((i) => (i.key === item.key ? failed : i)));
      for (const listener of this.failedListeners) listener(failed);
    }
  }

  private update(items: readonly OutboxItem[]): void {
    this.items = items;
    for (const listener of this.listeners) listener();
  }

  /** Change only one message in the stored list: another tab can have messages there too. */
  private save(change: (saved: SavedItem[]) => SavedItem[]): void {
    const saved = change(load(this.storage.get(this.storageKey)));
    this.storage.set(this.storageKey, saved.length > 0 ? JSON.stringify(saved) : "");
  }
}

function load(saved: string | null): SavedItem[] {
  if (!saved) return [];
  try {
    return JSON.parse(saved) as SavedItem[];
  } catch {
    return [];
  }
}

const outboxes = new WeakMap<Storage, Map<string, Outbox>>();

function outboxFor(storage: Storage, draftKey: string): Outbox {
  let byKey = outboxes.get(storage);
  if (!byKey) outboxes.set(storage, (byKey = new Map()));
  let outbox = byKey.get(draftKey);
  if (!outbox) byKey.set(draftKey, (outbox = new Outbox(storage, `${draftKey}.outbox`)));
  return outbox;
}

/** The outbox of one conversation. `draftKey` is the key of its Composer draft. */
export function useOutbox(draftKey: string) {
  const { storage } = useFeaturesConfig();
  const outbox = outboxFor(storage, draftKey);
  const items = useSyncExternalStore(outbox.subscribe, outbox.getItems, outbox.getItems);
  /** A button that sends a fixed text: a double tap sends it one time. */
  const sendOnce = (text: string, deliver: Deliver) => {
    if (outbox.getItems().some((i) => i.status === "sending" && i.text === text)) return;
    outbox.send({ markdown: text, text }, deliver);
  };
  return { outbox, items, sendOnce };
}

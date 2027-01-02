import type { SurfaceQuote } from "@duckbot/domain";
import { useSyncExternalStore } from "react";
import { useUserText } from "../../app/config";
import type { UserText } from "../../app/user-text";
import { newId } from "./bot-socket";
import type { OutgoingMessage } from "./chat-uploads";

/**
 * User messages of one chat, Group, Channel, or Thread that the server did not confirm yet. The list is
 * outside React and in app storage: a message is not lost when the User opens another page before
 * the answer. On web and Desktop it also stays after the app closes (mobile keeps drafts in memory
 * only). Each message keeps its idempotency key, so a retry after a
 * lost answer creates no second message. Sign-out deletes the list (`UserText`).
 */
export interface OutboxItem {
  key: string;
  /** Composer Markdown, to put the text back as the User wrote it. */
  markdown: string;
  /** Text that goes to the server. */
  text: string;
  /** A retry sends the same Quote, because the server compares it. */
  quote?: SurfaceQuote | undefined;
  /** Direct chat: the Project for a Coding Agent. */
  project?: OutgoingMessage["project"];
  createdAt: number;
  status: "sending" | "sent" | "failed";
  error?: unknown;
}

type Unsent = Pick<OutboxItem, "markdown" | "text" | "quote" | "project">;
type SavedItem = Unsent & Pick<OutboxItem, "key" | "createdAt">;
export type Deliver = (
  text: string,
  idempotencyKey: string,
  quote?: SurfaceQuote,
  project?: OutgoingMessage["project"],
) => Promise<unknown>;

/** The same message again keeps its key. */
export function sameMessage(a: Pick<OutboxItem, "text" | "quote">, b: Pick<OutboxItem, "text" | "quote">): boolean {
  return a.text === b.text && a.quote?.messageId === b.quote?.messageId && a.quote?.text === b.quote?.text;
}

export class Outbox {
  private items: readonly OutboxItem[];
  private readonly listeners = new Set<() => void>();
  private readonly failedListeners = new Set<(item: OutboxItem) => void>();

  constructor(
    private readonly userText: UserText,
    private readonly name: string,
  ) {
    // The app closed before the answer: show these messages as failed.
    this.items = load(userText.get(name)).map((item) => ({ ...item, status: "failed" }));
    userText.onClose(() => this.update([]));
  }

  readonly getItems = () => this.items;

  readonly subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };

  // A mounted Group or Channel keeps the bubble until its saved row arrives.
  private showingMessages = false;
  readonly showUntilConfirmed = () => {
    this.showingMessages = true;
    return () => {
      this.showingMessages = false;
      this.update(this.items.filter((i) => i.status !== "sent"));
    };
  };

  readonly onFailed = (listener: (item: OutboxItem) => void) => {
    this.failedListeners.add(listener);
    return () => void this.failedListeners.delete(listener);
  };

  /** `key`: the message had this key before and is the same again. */
  send({ key = newId("msg"), ...message }: Unsent & { key?: string }, deliver: Deliver): void {
    // The User signed out, maybe in another tab: another User can have the session now.
    if (!this.userText.isOpen) return;
    const saved: SavedItem = { ...message, key, createdAt: Date.now() };
    const item: OutboxItem = { ...saved, status: "sending" };
    this.update([...this.items, item]);
    this.save((list) => [...list, saved]);
    void this.run(item, deliver);
  }

  /** Send a failed message again with the same key. A second call while it sends does nothing. */
  retry(key: string, deliver: Deliver): void {
    if (!this.userText.isOpen) return;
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
      await deliver(item.text, item.key, ...args(item));
      if (!this.showingMessages) return this.remove(item.key);
      this.save((list) => list.filter((i) => i.key !== item.key));
      this.update(this.items.map((i) => (i === item ? { ...item, status: "sent" } : i)));
    } catch (error) {
      // Sign-out deleted this message while it was on its way.
      if (!this.userText.isOpen || !this.items.includes(item)) return;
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
    const saved = change(load(this.userText.get(this.name)));
    this.userText.set(this.name, saved.length > 0 ? JSON.stringify(saved) : "");
  }
}

/** Only the values that the message has. */
function args({ quote, project }: OutboxItem): [SurfaceQuote?, OutgoingMessage["project"]?] {
  return project ? [quote, project] : quote ? [quote] : [];
}

function load(saved: string | null): SavedItem[] {
  if (!saved) return [];
  try {
    return JSON.parse(saved) as SavedItem[];
  } catch {
    return [];
  }
}

const outboxes = new WeakMap<UserText, Map<string, Outbox>>();

function outboxFor(userText: UserText, draftKey: string): Outbox {
  let byKey = outboxes.get(userText);
  if (!byKey) outboxes.set(userText, (byKey = new Map()));
  let outbox = byKey.get(draftKey);
  if (!outbox) byKey.set(draftKey, (outbox = new Outbox(userText, `${draftKey}.outbox`)));
  return outbox;
}

/** The outbox of one conversation. `draftKey` is the key of its Composer draft. */
export function useOutbox(draftKey: string) {
  const outbox = outboxFor(useUserText(), draftKey);
  const items = useSyncExternalStore(outbox.subscribe, outbox.getItems, outbox.getItems);
  /** A button that sends a fixed text: a double tap sends it one time. */
  const sendOnce = (text: string, deliver: Deliver) => {
    if (outbox.getItems().some((i) => i.status === "sending" && i.text === text)) return;
    outbox.send({ markdown: text, text }, deliver);
  };
  return { outbox, items, sendOnce };
}

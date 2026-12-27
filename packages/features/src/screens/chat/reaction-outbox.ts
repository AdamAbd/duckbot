import { ApiError, queryKeys, useApiClient } from "@duckbot/data";
import { QUICK_EMOJIS, type ChatMessage, type MessageReactions, type Reaction } from "@duckbot/domain";
import { toast, type MessageReaction, type ReactionPicker } from "@duckbot/ui";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { useUserText } from "../../app/config";
import type { UserText } from "../../app/user-text";

/** The newest choice of the User for one message. `null` removes the reaction. */
export interface ReactionChoice {
  messageId: string;
  emoji: string | null;
  /** `waiting`: there was no connection. It goes out one time when the connection is back. */
  status: "sending" | "waiting";
}

export interface ReactionTransport {
  send: (messageId: string, emoji: string | null) => Promise<MessageReactions>;
  onSaved: (saved: MessageReactions) => void;
  /** The server refused it. The choice is gone. */
  onFailed: (messageId: string, emoji: string | null) => void;
}

const RETRY_MS = 5000;

/**
 * Reactions that the server did not confirm yet. The list is outside React, so it stays when the User opens another
 * page, and only in memory. Each message has at most one request at a time, so the newest choice always wins.
 * Sign-out deletes the list (`UserText`).
 */
export class ReactionOutbox {
  private choices: readonly ReactionChoice[] = [];
  private readonly listeners = new Set<() => void>();
  private readonly busy = new Set<string>();
  private timer: ReturnType<typeof setTimeout> | undefined;
  private transport: ReactionTransport | undefined;

  constructor(private readonly userText: UserText) {
    userText.onClose(() => {
      clearTimeout(this.timer);
      this.update([]);
    });
  }

  readonly getChoices = () => this.choices;

  readonly subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };

  /** The newest page of this Bot does the work, also for a choice from an older page. */
  connect(transport: ReactionTransport): void {
    this.transport = transport;
  }

  choose(messageId: string, emoji: string | null): void {
    if (!this.userText.isOpen) return;
    this.update([...this.others(messageId), { messageId, emoji, status: "sending" }]);
    void this.run(messageId);
  }

  /** Send the choices that wait. Call it when the connection is back. */
  flush(): void {
    clearTimeout(this.timer);
    this.timer = undefined;
    for (const { messageId, status } of this.choices) if (status === "waiting") void this.run(messageId);
  }

  private async run(messageId: string): Promise<void> {
    const { transport } = this;
    const choice = this.choices.find((c) => c.messageId === messageId);
    // The User signed out, maybe in another tab: another User can have the session now.
    if (!transport || !choice || !this.userText.isOpen || this.busy.has(messageId)) return;
    this.busy.add(messageId);
    const result = await transport.send(messageId, choice.emoji).then(
      (saved) => ({ saved }),
      (error: unknown) => ({ error }),
    );
    this.busy.delete(messageId);
    if (!this.userText.isOpen) return;
    // The User changed the choice during the request.
    if (this.choices.find((c) => c.messageId === messageId)?.emoji !== choice.emoji) return this.run(messageId);
    if ("saved" in result) {
      transport.onSaved(result.saved);
      this.update(this.others(messageId));
    } else if (result.error instanceof ApiError) {
      this.update(this.others(messageId));
      // The message is gone, for example after Retry on another Surface.
      if (result.error.status !== 404) transport.onFailed(messageId, choice.emoji);
    } else {
      this.update([...this.others(messageId), { ...choice, status: "waiting" }]);
      this.timer ??= setTimeout(() => this.flush(), RETRY_MS);
    }
  }

  private others(messageId: string) {
    return this.choices.filter((c) => c.messageId !== messageId);
  }

  private update(choices: readonly ReactionChoice[]): void {
    this.choices = choices;
    for (const listener of this.listeners) listener();
  }
}

const outboxes = new WeakMap<UserText, Map<string, ReactionOutbox>>();

function outboxFor(userText: UserText, bot: string): ReactionOutbox {
  let byBot = outboxes.get(userText);
  if (!byBot) outboxes.set(userText, (byBot = new Map()));
  let outbox = byBot.get(bot);
  if (!outbox) byBot.set(bot, (outbox = new ReactionOutbox(userText)));
  return outbox;
}

const RECENT_KEY = "emojis";
const RECENT_COUNT = 14;

/** Reactions of one Bot thread: what each message shows, and what the emoji controls need. */
export function useReactions(bot: string, botName: string, threadId: string, connection: string) {
  const api = useApiClient();
  const qc = useQueryClient();
  const userText = useUserText();
  const outbox = outboxFor(userText, bot);
  const choices = useSyncExternalStore(outbox.subscribe, outbox.getChoices, outbox.getChoices);
  const [recent, setRecent] = useState<readonly string[]>([]);
  useEffect(() => setRecent(userText.get(RECENT_KEY)?.split(" ").filter(Boolean) ?? []), [userText]);

  useEffect(() => {
    outbox.connect({
      send: (messageId, emoji) => api.setReaction(bot, messageId, emoji),
      onSaved: ({ messageId, reactions }) => {
        const queryKey = queryKeys.messages(bot, threadId);
        qc.setQueryData<ChatMessage[]>(queryKey, (list) =>
          list?.map((m) => (m.id === messageId ? { ...m, reactions } : m)),
        );
        // A refetch from before the save must not bring the old reaction back.
        void qc.invalidateQueries({ queryKey });
      },
      onFailed: (messageId, emoji) =>
        toast.error("Couldn't react", {
          action: { label: "Try again", onClick: () => outbox.choose(messageId, emoji) },
        }),
    });
  }, [api, bot, outbox, qc, threadId]);
  useEffect(() => {
    if (connection === "open") outbox.flush();
  }, [connection, outbox]);

  return useMemo(
    () =>
      (messageId: string, saved: readonly Reaction[] = []) => {
        const choice = choices.find((c) => c.messageId === messageId);
        const selected = choice ? choice.emoji : (saved.find((r) => r.author === "user")?.emoji ?? null);
        const fromBot = saved.find((r) => r.author === "bot")?.emoji;
        const reactions: MessageReaction[] = [
          ...(fromBot ? [{ emoji: fromBot, mine: false, label: `${botName} reacted ${fromBot}` }] : []),
          ...(selected
            ? [
                {
                  emoji: selected,
                  mine: true,
                  label: `You reacted ${selected}`,
                  waiting: choice !== undefined && (choice.status === "waiting" || connection === "reconnecting"),
                },
              ]
            : []),
        ];
        const picker: ReactionPicker = {
          quick: QUICK_EMOJIS,
          recent,
          selected,
          onPick: (emoji) => {
            outbox.choose(messageId, emoji === selected ? null : emoji);
            if (emoji === selected) return;
            const next = [emoji, ...recent.filter((e) => e !== emoji)].slice(0, RECENT_COUNT);
            setRecent(next);
            userText.set(RECENT_KEY, next.join(" "));
          },
        };
        return { reactions, picker };
      },
    [choices, recent, outbox, userText, botName, connection],
  );
}

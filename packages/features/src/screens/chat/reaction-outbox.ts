import { ApiError, queryKeys, useApiClient } from "@duckbot/data";
import {
  QUICK_EMOJIS,
  type ChannelState,
  type ChatMessage,
  type GroupState,
  type MessageReactions,
  type Reaction,
  type SurfaceMessageReactions,
  type SurfaceReaction,
  type ThreadDetail,
} from "@duckbot/domain";
import { toast, type MessageReaction, type ReactionPicker } from "@duckbot/ui";
import { notifyManager, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from "react";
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

  /** The newest page of this conversation does the work, also for a choice from an older page. */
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
      // React Query tells the page about the new list in a later task. The choice stays until then, so the
      // reaction does not disappear for a moment. A newer choice of the User has its own request.
      await new Promise<void>((done) => notifyManager.schedule(done));
      this.update(this.choices.filter((c) => c !== choice));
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

function outboxFor(userText: UserText, key: string): ReactionOutbox {
  let byKey = outboxes.get(userText);
  if (!byKey) outboxes.set(userText, (byKey = new Map()));
  let outbox = byKey.get(key);
  if (!outbox) byKey.set(key, (outbox = new ReactionOutbox(userText)));
  return outbox;
}

const RECENT_KEY = "emojis";
const RECENT_COUNT = 14;

/** The choices of the User in one conversation, and the emoji controls for a message. */
function useUserReactions(
  /** The slug of a Bot, `group:<id>`, or `channel:<slug>`. */
  key: string,
  /** The connection is there. */
  open: boolean,
  { send, onSaved }: Pick<ReactionTransport, "send" | "onSaved">,
) {
  const userText = useUserText();
  const outbox = outboxFor(userText, key);
  const choices = useSyncExternalStore(outbox.subscribe, outbox.getChoices, outbox.getChoices);
  const [recent, setRecent] = useState<readonly string[]>([]);
  useEffect(() => setRecent(userText.get(RECENT_KEY)?.split(" ").filter(Boolean) ?? []), [userText]);

  useEffect(() => {
    outbox.connect({
      send,
      onSaved,
      onFailed: (messageId, emoji) =>
        toast.error("Couldn't react", {
          action: { label: "Try again", onClick: () => outbox.choose(messageId, emoji) },
        }),
    });
  }, [outbox, send, onSaved]);
  useEffect(() => {
    if (open) outbox.flush();
  }, [open, outbox]);

  return useCallback(
    (messageId: string, saved: readonly Reaction[]) => {
      const choice = choices.find((c) => c.messageId === messageId);
      const selected = choice ? choice.emoji : (saved.find((r) => r.author === "user")?.emoji ?? null);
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
      return { choice, selected, picker };
    },
    [choices, recent, outbox, userText],
  );
}

/** Reactions of the direct chat with one Bot: what each message shows, and what the emoji controls need. */
export function useReactions(bot: string, botName: string, connection: string) {
  const api = useApiClient();
  const qc = useQueryClient();
  const transport = useMemo(
    () => ({
      send: (messageId: string, emoji: string | null) => api.setReaction(bot, messageId, emoji),
      onSaved: ({ messageId, reactions }: MessageReactions) => {
        const queryKey = queryKeys.messages(bot);
        qc.setQueryData<ChatMessage[]>(queryKey, (list) =>
          list?.map((m) => (m.id === messageId ? { ...m, reactions } : m)),
        );
        // A refetch from before the save must not bring the old reaction back.
        void qc.invalidateQueries({ queryKey });
      },
    }),
    [api, bot, qc],
  );
  const mine = useUserReactions(bot, connection === "open", transport);

  return useCallback(
    (messageId: string, saved: readonly Reaction[] = []) => {
      const { choice, selected, picker } = mine(messageId, saved);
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
      return { reactions, picker };
    },
    [mine, botName, connection],
  );
}

/** Where the messages of a Group or a Channel are. A Thread is in its Channel. */
export type SurfacePlace = { kind: "group"; id: string } | { kind: "channel"; slug: string };

/** Reactions of a Group, or of a Channel and its Threads. The same emojis are one stack with a count. */
export function useSurfaceReactions(place: SurfacePlace, connected: boolean, nameOf: (botId: string) => string) {
  const api = useApiClient();
  const qc = useQueryClient();
  const { kind } = place;
  const address = place.kind === "group" ? place.id : place.slug;
  const transport = useMemo(
    () => ({
      send: (messageId: string, emoji: string | null) =>
        kind === "group"
          ? api.setGroupReaction(address, messageId, emoji)
          : api.setChannelReaction(address, messageId, emoji),
      onSaved: ({ messageId, reactions }: SurfaceMessageReactions) => {
        const change = <T extends { id: string }>(m: T): T => (m.id === messageId ? { ...m, reactions } : m);
        const queryKey = kind === "group" ? queryKeys.groupState(address) : queryKeys.channel(address);
        if (kind === "group")
          qc.setQueryData<GroupState>(queryKey, (s) => s && { ...s, messages: s.messages.map(change) });
        else {
          qc.setQueryData<ChannelState>(
            queryKeys.channelState(address),
            (s) => s && { ...s, threads: s.threads.map((t) => ({ ...t, opening: change(t.opening) })) },
          );
          qc.setQueriesData<ThreadDetail>(
            { queryKey: queryKeys.threads(address) },
            (d) =>
              d && { ...d, thread: { ...d.thread, opening: change(d.thread.opening) }, replies: d.replies.map(change) },
          );
        }
        // A refetch from before the save must not bring the old reaction back.
        void qc.invalidateQueries({ queryKey });
      },
    }),
    [api, address, kind, qc],
  );
  const mine = useUserReactions(`${kind}:${address}`, connected, transport);

  return useCallback(
    (messageId: string, saved: readonly SurfaceReaction[] = []) => {
      const { choice, selected, picker } = mine(messageId, saved);
      const all = saved.filter((r) => r.author === "bot" || r.emoji === selected);
      if (selected && !all.some((r) => r.author === "user")) all.push({ author: "user", emoji: selected });
      const reactions = [...new Set(all.map((r) => r.emoji))].map((emoji): MessageReaction => {
        const stack = all.filter((r) => r.emoji === emoji);
        const bots = stack.flatMap((r) =>
          r.author === "bot" ? [r.name ?? (r.botId ? nameOf(r.botId) : "A Bot")] : [],
        );
        const names = emoji === selected ? ["You", ...bots] : bots;
        const last = names.at(-1);
        const who = names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${last}` : last;
        return {
          emoji,
          mine: emoji === selected,
          count: stack.length,
          label: `${who} reacted ${emoji}`,
          waiting: emoji === selected && choice?.status === "waiting",
        };
      });
      return { reactions, picker };
    },
    [mine, nameOf],
  );
}

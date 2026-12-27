import type { ApiClient } from "@duckbot/data";
import { onlineManager } from "@tanstack/react-query";
import type { UserText } from "../../app/user-text";
import { BotSocket, projectProps } from "./bot-socket";
import type { ChatUploads, MessageProject } from "./chat-uploads";

/** Time for the frame to leave before the socket closes. */
const CLOSE_MS = 2_000;

interface Kept {
  uploads: ChatUploads;
  /** The chat is open again and sends the message itself. */
  stop: () => void;
}
const kept = new WeakMap<UserText, Map<string, Kept>>();

export interface KeepSendingOptions {
  uploads: ChatUploads;
  userText: UserText;
  draftKey: string;
  api: ApiClient;
  bot: string;
  bearer: boolean;
  /** Takes the held message, one time. */
  take: () => { text: string; project?: MessageProject } | null;
  onEnd: () => void;
}

/** The uploads of a chat that the User left while a message waited. Also after one of them failed. */
export function keptUploads(userText: UserText, draftKey: string): ChatUploads | undefined {
  return kept.get(userText)?.get(draftKey)?.uploads;
}

/** The chat is open again. */
export function stopKeeping(userText: UserText, draftKey: string): void {
  kept.get(userText)?.get(draftKey)?.stop();
}

/**
 * The User left the chat while a message waits for its files. The uploads go on, and the message goes
 * out over its own socket. The draft text stays in the storage until then. A failed upload sends
 * nothing: the files wait here until the User opens the chat again.
 */
export function keepSending(options: KeepSendingOptions): void {
  const { uploads, userText, draftKey, api, bot, bearer, take, onEnd } = options;
  let socket: BotSocket | null = null;
  const sync = () => uploads.setConnected(onlineManager.isOnline());
  const stop = () => {
    for (const off of offs) off();
    socket?.stop();
    socket = null;
    uploads.onReady(() => {});
    kept.get(userText)?.delete(draftKey);
    onEnd();
  };
  const offs = [
    onlineManager.subscribe(sync),
    userText.onClose(() => {
      uploads.close();
      stop();
    }),
  ];
  let byKey = kept.get(userText);
  if (!byKey) kept.set(userText, (byKey = new Map()));
  byKey.set(draftKey, { uploads, stop });

  sync();
  uploads.onReady(() => {
    if (socket) return;
    const own = new BotSocket({ api, bot, bearer });
    socket = own;
    own.onStatus((status) => {
      // A closed `UserText`: the User signed out, maybe in another tab.
      if (status !== "open" || socket !== own || !userText.isOpen) return;
      const message = take();
      if (!message) return;
      own.sendText({ text: message.text, forwardedProps: projectProps(message.project) });
      userText.set(draftKey, "");
      socket = null;
      stop();
      setTimeout(() => own.stop(), CLOSE_MS);
    });
    own.start();
  });
}

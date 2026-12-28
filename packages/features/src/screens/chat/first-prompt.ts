import { useCallback, useEffect, useEffectEvent, useSyncExternalStore } from "react";
import { useUserText } from "../../app/config";
import type { UserText } from "../../app/user-text";

/**
 * A prompt that the User selected on another page, for example on the page of an App. The chat sends it
 * when it is open. It is only in memory and never in the address: a link must not send a message.
 */
interface FirstPrompt {
  text: string;
  until: number;
}
/** An old prompt must not go out when the User opens the chat much later. */
const TTL_MS = 60_000;

const prompts = new WeakMap<UserText, Map<string, FirstPrompt>>();
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

/** Gives a prompt to the chat with one Bot. Open that chat after it. */
export function useGiveFirstPrompt(): (bot: string, text: string) => void {
  const userText = useUserText();
  return useCallback(
    (bot, text) => {
      if (!userText.isOpen) return;
      let byBot = prompts.get(userText);
      if (!byBot) prompts.set(userText, (byBot = new Map()));
      byBot.set(bot, { text, until: Date.now() + TTL_MS });
      for (const listener of listeners) listener();
    },
    [userText],
  );
}

/** Sends the prompt one time, when the chat is `ready`. */
export function useSendFirstPrompt(bot: string, ready: boolean, send: (text: string) => void): void {
  const userText = useUserText();
  const read = () => prompts.get(userText)?.get(bot);
  const prompt = useSyncExternalStore(subscribe, read, read);
  const take = useEffectEvent(() => {
    // Taken before it goes out: a second effect finds nothing.
    if (!prompt || !prompts.get(userText)?.delete(bot)) return;
    if (userText.isOpen && Date.now() < prompt.until) send(prompt.text);
  });
  useEffect(() => {
    if (ready && prompt) take();
  }, [ready, prompt]);
}

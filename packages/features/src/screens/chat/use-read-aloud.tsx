import { ApiError, useApiClient, useModelSlots, useSettingsOfBots, type ChatFilePlace } from "@duckbot/data";
import { resolveAdvancedModel } from "@duckbot/domain";
import { PLATFORM, SpeechPlayer, type SpeechPlayerProps } from "@duckbot/ui";
import { useEffect, useSyncExternalStore, type ReactNode } from "react";
import { useUserText } from "../../app/config";
import type { UserText } from "../../app/user-text";
import { useNavigation } from "../../navigation";
import { vendorLabel } from "../settings/catalog";
import { useOpenSettings } from "./problem-card";
import { ReadAloud, type ReplyToRead } from "./read-aloud";

const NO_BOTS: readonly string[] = [];
const readers = new WeakMap<UserText, ReadAloud>();

/** One player for each signed-in User. Sign-out closes it, also from another tab. */
function useReader(): ReadAloud {
  const api = useApiClient();
  const user = useUserText();
  let reader = readers.get(user);
  if (!reader) {
    const next = new ReadAloud((reply, signal) => api.readAloud(reply.place, reply.id, signal));
    readers.set(user, (reader = next));
    user.onClose(() => next.signOut());
  }
  return reader;
}

/** Starts `Read aloud` for a reply of `bot`. `undefined`: this Bot cannot read it, so the action is hidden. */
export type ReadAloudAction = (bot: string | undefined, id: string | undefined) => (() => void) | undefined;

/**
 * `Read aloud` (#216) for the messages of one conversation. `bots`: the Bots with a reply here. Each Bot reads its
 * own replies with its own Speech Model. `ids`: the messages that the conversation has now. The voice stops when
 * its message goes away, and when the User leaves the conversation.
 */
export function useReadAloud(
  where: string,
  place: ChatFilePlace,
  bots: readonly string[],
  ids?: readonly string[],
): ReadAloudAction {
  const reader = useReader();
  const slots = useModelSlots().data;
  // Mobile has no audio player yet, so it does not load the settings.
  const settings = useSettingsOfBots(PLATFORM === "web" ? bots : NO_BOTS);
  const held = useSyncExternalStore(
    reader.subscribe,
    () => reader.get().held,
    () => false,
  );
  useEffect(() => () => reader.leave(where), [reader, where]);
  useEffect(() => {
    if (ids) reader.keep(where, new Set(ids));
  }, [reader, where, ids]);

  return (bot, id) => {
    const own = bot === undefined ? undefined : settings[bots.indexOf(bot)]?.data;
    const speech = slots && own && !own.paused ? resolveAdvancedModel(slots, own.brain, "speech") : null;
    if (!speech || !id || held) return undefined;
    const { vendor, model } = speech.model;
    const source = JSON.stringify([bot, vendor, model, speech.voice]);
    const ownOf = own?.brain.advanced?.speech ? bot : undefined;
    return () => reader.start({ where, place, id, vendor, ownOf, source });
  };
}

const FAILED = "Can’t read this aloud right now.";

/** The player above the Composer where the User started it. `recording`: the microphone of this Composer is on. */
export function useSpeechPlayer(where: string, recording = false): ReactNode {
  const reader = useReader();
  const state = useSyncExternalStore(reader.subscribe, reader.get, reader.get);
  useEffect(() => {
    reader.hold(where, recording);
    return () => reader.hold(where, false);
  }, [reader, where, recording]);
  const { reply, step, cut, error, speed, held } = state;
  if (reply?.where !== where) return null;
  // The reply has only code or addresses. A second try gives the same answer.
  const noText = error instanceof ApiError && error.code === "bad_request";
  const player: SpeechPlayerProps = {
    state: step,
    position: reader.position,
    speed,
    disabled: held,
    onToggle: reader.toggle,
    onSpeed: reader.nextSpeed,
    onClose: reader.close,
  };
  if (error instanceof ApiError && error.details.reason === "model_stopped")
    return <StoppedPlayer {...player} problem={error.message} ownOf={reply.ownOf} />;
  return (
    <SpeechPlayer
      {...player}
      note={`${vendorLabel(reply.vendor)} gets the text of this reply.${cut ? " It is long, so only the first part has audio." : ""}`}
      problem={noText ? error.message : FAILED}
      onRetry={noText ? undefined : reader.retry}
    />
  );
}

/** The vendor stopped the Model, so it got no text, and a second try gives the same answer. */
function StoppedPlayer({ ownOf, ...player }: SpeechPlayerProps & Pick<ReplyToRead, "ownOf">) {
  const openSettings = useOpenSettings();
  const nav = useNavigation();
  return (
    <SpeechPlayer
      {...player}
      onChoose={() =>
        ownOf
          ? nav.navigate({ pathname: `/chat/${ownOf}`, search: { panel: "profile", view: "models" } })
          : openSettings("models", { slot: "speech" })
      }
    />
  );
}

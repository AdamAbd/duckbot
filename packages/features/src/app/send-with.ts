import { useMe } from "@duckbot/data";
import type { SendWith } from "@duckbot/domain";

/** The key that sends in each Composer (Settings > General). */
export function useSendWith(): SendWith {
  return useMe().data?.user.sendWith ?? "enter";
}

/** The name of `mod-enter` on this device. The Composer uses the same rule for the key. */
export function modEnterLabel(platform = globalThis.navigator?.platform ?? ""): string {
  return /Mac|iPhone|iPad|iPod/.test(platform) ? "⌘ Enter" : "Ctrl Enter";
}

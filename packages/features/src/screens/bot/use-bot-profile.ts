import { queryKeys, useBotSettings, useUpdateBot } from "@duckbot/data";
import { UpdateBotInput, type Bot } from "@duckbot/domain";
import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useSyncExternalStore } from "react";

interface Draft {
  /** `undefined`: no change. */
  name?: string | undefined;
  instructions?: string | undefined;
  state: "editing" | "saving" | "failed";
}

const fits = (field: "name" | "instructions", value: string) => UpdateBotInput.shape[field].safeParse(value).success;

/** Text that the User typed, in the query cache. Its own hook, because `useQuery` updates too late for a text field. */
function useDraft(bot: string) {
  const qc = useQueryClient();
  const read = () => qc.getQueryData<Draft>(queryKeys.botDraft(bot)) ?? null;
  const draft = useSyncExternalStore(
    useCallback((onChange) => qc.getQueryCache().subscribe(onChange), [qc]),
    read,
    read,
  );
  const set = (next: Draft | null) => {
    const queryKey = queryKeys.botDraft(bot);
    if (!next) return qc.removeQueries({ queryKey, exact: true });
    qc.setQueryDefaults(queryKeys.allDrafts, { gcTime: Infinity });
    qc.setQueryData<Draft>(queryKey, next);
  };
  return { draft, set, read };
}

/**
 * The name and the instructions of one Bot, with the changes that are not saved yet. The changes stay in the query
 * cache: they survive another tab, another page and a closed panel, and sign-out removes them.
 */
export function useBotProfile(bot: Bot) {
  const { draft, set, read } = useDraft(bot.slug);
  const settings = useBotSettings(bot.slug);
  const { mutateAsync } = useUpdateBot(bot.slug);
  const saved = { name: bot.name, instructions: settings.data?.instructions };
  const name = draft?.name ?? saved.name;
  const instructions = draft?.instructions ?? saved.instructions;
  const nameError = !name.trim() ? "Enter a name." : fits("name", name) ? null : "Use 80 characters or fewer.";
  const instructionsError =
    instructions === undefined || fits("instructions", instructions)
      ? null
      : `Use 4,000 characters or fewer. You have ${instructions.trim().length.toLocaleString("en-US")}.`;

  const edit = (field: "name" | "instructions", value: string) => {
    const next: Draft = { ...draft, state: "editing", [field]: value === saved[field] ? undefined : value };
    set(next.name === undefined && next.instructions === undefined ? null : next);
  };
  const save = async () => {
    if (!draft || draft.state === "saving" || nameError || instructionsError) return;
    set({ ...draft, state: "saving" });
    try {
      await mutateAsync({
        ...(draft.name === undefined ? {} : { name: draft.name.trim() }),
        ...(draft.instructions === undefined ? {} : { instructions: draft.instructions.trim() }),
      });
      set(null);
    } catch {
      // After sign-out the cache is empty, and it must stay empty.
      if (read()) set({ ...draft, state: "failed" });
    }
  };

  return {
    settings,
    name,
    instructions,
    nameError,
    instructionsError,
    changed: draft !== null,
    saving: draft?.state === "saving",
    failed: draft?.state === "failed",
    edit,
    save,
    cancel: () => set(null),
  };
}

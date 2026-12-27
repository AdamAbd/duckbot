import {
  CODING_AGENT_LABELS,
  MODEL_SLOT_LABELS,
  canonicalModelId,
  interactiveBrain,
  modelKey,
  standInModel,
  type BrainOverrides,
  type CodingAgent,
  type ModelSlots,
  type ModelVendor,
  type TurnState,
} from "@duckbot/domain";
import type { AppLogoName, BotIdentityProps } from "@duckbot/ui";
import { MODEL_LOGOS, modelLabel } from "../settings/catalog";

const AGENT_LOGOS: Record<CodingAgent, AppLogoName> = {
  "claude-code": "claude-code",
  codex: "codex",
  agy: "antigravity",
};

type Turn = Pick<TurnState, "origin" | "startedAt" | "steps">;

/**
 * The second line of the pill in the Top Bar: the Model that this Bot uses in chat. If a different
 * Model gave the last answer, the line shows that Model and its role, for example
 * `Gemini 3 Pro · Backup`. It goes back when the selected Model answers, or when the User selects
 * another Model.
 */
export function activeModel(
  slots: ModelSlots | undefined,
  brain: BrainOverrides | undefined,
  turns: readonly Turn[],
): Pick<BotIdentityProps, "detail" | "logo"> {
  if (!slots || !brain) return {};
  const agent = interactiveBrain(slots, brain).agent;
  const main = (brain.main ?? slots.main)?.model;
  const selected =
    agent ?? (main && modelKey({ vendor: main.vendor, model: canonicalModelId(main.vendor, main.model) }));

  let last: Turn | undefined;
  for (const turn of turns) {
    // Background work has its own Model.
    if (turn.origin === "user" && (!last || turn.startedAt >= last.startedAt)) last = turn;
  }
  const standIn = last && standInModel(last.steps);
  if (standIn && standIn.instead === selected) {
    const role = standIn.slot === "main" ? "" : ` · ${MODEL_SLOT_LABELS[standIn.slot].replace(" Model", "")}`;
    return { detail: modelLabel(standIn.model) + role, logo: MODEL_LOGOS[standIn.vendor as ModelVendor] };
  }
  if (agent) return { detail: CODING_AGENT_LABELS[agent], logo: AGENT_LOGOS[agent] };
  return main ? { detail: modelLabel(main.model), logo: MODEL_LOGOS[main.vendor] } : {};
}

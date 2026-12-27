import {
  CODING_AGENT_LABELS,
  MODEL_SLOT_LABELS,
  canonicalModelId,
  interactiveBrain,
  modelKey,
  standInModel,
  type BrainOverrides,
  type ModelSlots,
  type ModelVendor,
  type TurnState,
} from "@duckbot/domain";
import type { BotIdentityProps } from "@duckbot/ui";
import { AGENT_LOGOS } from "../computer/bridge";
import { MODEL_LOGOS, modelLabel } from "../settings/catalog";

type Turn = Pick<TurnState, "origin" | "startedAt" | "status" | "steps">;

/** The avatar shows `works` for these steps. A change of the Model is not work. */
export const isWork = (step: Pick<TurnState["steps"][number], "kind">) =>
  step.kind !== "notice" && step.kind !== "failover";

/**
 * The second line of the pill in the Top Bar: the Model that this Bot uses in chat. If a different
 * Model answers, the line shows that Model and its role, for example `Gemini 3 Pro · Backup`. It goes
 * back at the next turn, after a failure, or when the User selects another Model.
 */
export function activeModel(
  slots: ModelSlots | undefined,
  brain: BrainOverrides | undefined,
  turns: readonly Turn[],
): Pick<BotIdentityProps, "detail" | "logo"> {
  if (!slots || !brain) return {};
  const { agent, claude, codex } = interactiveBrain(slots, brain);
  const main = (brain.main ?? slots.main)?.model;
  const mainKey = main && modelKey({ vendor: main.vendor, model: canonicalModelId(main.vendor, main.model) });

  let last: Turn | undefined;
  for (const turn of turns) {
    // Background work has its own Model.
    if (turn.origin === "user" && (!last || turn.startedAt >= last.startedAt)) last = turn;
  }
  const standIn = last && last.status !== "failed" ? standInModel(last.steps) : null;
  if (standIn && standIn.instead === (agent ?? mainKey)) {
    // Without a Background Model, its slot has the Main Model.
    const own = standIn.slot === "main" || modelKey(standIn) === mainKey;
    const role = own ? "" : ` · ${MODEL_SLOT_LABELS[standIn.slot].replace(" Model", "")}`;
    return { detail: modelLabel(standIn.model) + role, logo: MODEL_LOGOS[standIn.vendor as ModelVendor] };
  }
  if (agent) {
    // The server uses Sonnet when the User selects no Model for Claude Code.
    const claudeModel = claude?.model ?? "sonnet";
    const model =
      agent === "claude-code"
        ? claudeModel.charAt(0).toUpperCase() + claudeModel.slice(1)
        : codex?.model && modelLabel(codex.model);
    const name = CODING_AGENT_LABELS[agent];
    return { detail: model ? `${name} · ${model}` : name, logo: AGENT_LOGOS[agent] };
  }
  return main ? { detail: modelLabel(main.model), logo: MODEL_LOGOS[main.vendor] } : {};
}

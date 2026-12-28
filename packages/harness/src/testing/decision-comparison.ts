import { createHash } from "node:crypto";
import { groupRoutingPrompt, type ModelRef } from "@duckbot/domain";
import type { TokenUsage } from "@tanstack/ai";
import { z } from "zod";
import {
  askDecisionModel,
  decisionRequest,
  pickBots,
  ROUTING_SYSTEM_PROMPT,
  selectInBackground,
} from "../groups/decide-bots";
import { createDecisionAdapter } from "../turn/decision-model";
import { createModelAdapter, resolveAdvancedEndpoint, resolveModelEndpoint } from "../turn/model-router";
import { botsOf, DECISION_SET, type DecisionCase } from "./decision-set";

/**
 * The comparison of the Decision Model with the Background Model on the labeled test set (#212). The owner runs it one
 * time with paid Models and saves the answers. CI repeats only the calculation, with the saved answers.
 */
export const SavedAnswers = z.object({
  /** `synthetic` answers prove only the calculation. They say nothing about a Model. */
  source: z.enum(["live", "synthetic"]),
  date: z.iso.date(),
  /** `requestsHash()` at the time of the run. */
  requests: z.string(),
  decision: z.object({
    model: z.string(),
    /** The probability of yes for each Bot. `null`: an error or a timeout. */
    answers: z.record(z.string(), z.record(z.string(), z.number().min(0).max(1)).nullable()),
  }),
  background: z.object({
    model: z.string(),
    /** The selected Bots. `null`: the answer has no Bot of the Group. */
    answers: z.record(z.string(), z.array(z.string()).nullable()),
  }),
});
export type SavedAnswers = z.infer<typeof SavedAnswers>;

const requestsOf = (c: DecisionCase) => ({
  decision: JSON.stringify(decisionRequest(c.message, botsOf(c))),
  background: ROUTING_SYSTEM_PROMPT + groupRoutingPrompt(c.message, botsOf(c)),
});

/** Changes when a message, a Bot, or a prompt changes: saved answers are then too old. A new label changes nothing. */
export const requestsHash = (): string =>
  createHash("sha256")
    .update(JSON.stringify(DECISION_SET.map((c) => [c.id, requestsOf(c)])))
    .digest("hex")
    .slice(0, 16);

export interface Comparison {
  /** Wrong choices with the Decision Model. The Background Model decides when it is not sure, as in a Group. */
  wrong: string[];
  /** Wrong choices of the Background Model alone. */
  wrongBackground: string[];
  /** The number of cases that the Decision Model decides alone. */
  decided: number;
}

/** Count the wrong choices for one limit for `not sure`. */
export function compareAt(limit: number, saved: SavedAnswers, cases = DECISION_SET): Comparison {
  const result: Comparison = { wrong: [], wrongBackground: [], decided: 0 };
  for (const c of cases) {
    const lead = botsOf(c)[0]!.slug;
    const answer = saved.decision.answers[c.id];
    const selected = saved.background.answers[c.id];
    if (answer === undefined || selected === undefined) throw new Error(`No saved answer for ${c.id}`);
    // As in GroupEngine: the lead Bot replies when no Model decides.
    const background = selected ?? [lead];
    const picked =
      answer &&
      pickBots(
        Object.entries(answer).map(([slug, yes]) => ({ slug, yes })),
        limit,
      );
    if (picked) result.decided += 1;
    const expected = [...(c.expected.length ? c.expected : [lead])].sort().join();
    const isWrong = (slugs: string[]) => [...slugs].sort().join() !== expected;
    if (isWrong(picked ?? background)) result.wrong.push(c.id);
    if (isWrong(background)) result.wrongBackground.push(c.id);
  }
  return result;
}

/**
 * The limit for `not sure`, or `null` when the Decision Model fails the comparison. A limit passes when the Decision
 * Model makes no more wrong choices than the Background Model, and decides half of the cases or more: without this,
 * a Model that is never sure passes. The best limit has the fewest wrong choices, then the most sure cases. Limits with
 * the same result follow each other, so the middle one has the most distance to a different result.
 */
export function findLimit(saved: SavedAnswers, cases = DECISION_SET): number | null {
  const passed = Array.from({ length: 50 }, (_, i) => (50 + i) / 100)
    .map((limit) => ({ limit, ...compareAt(limit, saved, cases) }))
    .filter((r) => r.wrong.length <= r.wrongBackground.length && r.decided * 2 >= cases.length)
    .sort((a, b) => a.wrong.length - b.wrong.length || b.decided - a.decided || a.limit - b.limit);
  const best = passed.filter((r) => r.wrong.length === passed[0]!.wrong.length && r.decided === passed[0]!.decided);
  return best[Math.floor((best.length - 1) / 2)]?.limit ?? null;
}

/**
 * US$ for one million tokens (input, output) at OpenRouter without a discount, checked on 29 December 2026. The
 * comparison accepts only these Models, so that it can show a cost before it starts.
 */
export const COMPARED_DECISION_MODEL = "typesafe/jev-1.16";
export const BACKGROUND_PRICES: Record<string, readonly [number, number]> = {
  "anthropic/claude-haiku-5.5": [0.1, 0.5],
  "openai/gpt-6-luna": [0.1, 0.5],
  "google/gemini-3.1-flash-lite": [0.25, 1.5],
};
const DECISION_PRICE = [0.042, 0] as const;
/** Some Models think before they answer. */
const OUTPUT_TOKENS = 1_500;
/** The run stops before a new request when it costs more. */
export const MAX_COST = 0.5;
const REQUEST_TIMEOUT_MS = 60_000;
const PARALLEL = 4;

const cost = ([input, output]: readonly [number, number], tokensIn: number, tokensOut: number) =>
  (tokensIn * input + tokensOut * output) / 1_000_000;
const priceOf = (background: string) => {
  const price = BACKGROUND_PRICES[background];
  if (!price) throw new Error(`Select one of these Background Models: ${Object.keys(BACKGROUND_PRICES).join(", ")}`);
  return price;
};

/** The number of requests, and a high estimate of the cost in US$. */
export function planComparison(background: string, cases = DECISION_SET): { requests: number; costUsd: number } {
  const price = priceOf(background);
  // Three bytes for one token is more tokens than a real tokenizer gives.
  const tokens = (text: string) => Math.ceil(new TextEncoder().encode(text).length / 3);
  const costUsd = cases.reduce((sum, c) => {
    const request = requestsOf(c);
    return (
      sum + cost(DECISION_PRICE, tokens(request.decision), 0) + cost(price, tokens(request.background), OUTPUT_TOKENS)
    );
  }, 0);
  return { requests: cases.length * 2, costUsd };
}

export interface ComparisonRun {
  answers: SavedAnswers;
  requests: number;
  costUsd: number;
  /** Cases without an answer of the Decision Model. */
  failed: string[];
}

/**
 * Ask the two Models about each case with the code of a Group. Each question is one request: a second one throws. A
 * failed request of the Background Model stops the run, because the comparison is then not fair. An HTTP error of the
 * Decisions API also stops it: it tells about the key or the service, not about the Model. A timeout, or an answer that
 * is not valid, counts as `not sure`, as in a Group.
 */
export async function runComparison(
  options: { background: string; apiKey: string; date: string },
  request: typeof fetch,
  cases = DECISION_SET,
): Promise<ComparisonRun> {
  const price = priceOf(options.background);
  const ref = (model: string): ModelRef => ({ vendor: "openrouter", model });
  const run: ComparisonRun = {
    answers: {
      source: "live",
      date: options.date,
      requests: requestsHash(),
      decision: { model: COMPARED_DECISION_MODEL, answers: {} },
      background: { model: options.background, answers: {} },
    },
    requests: 0,
    costUsd: 0,
    failed: [],
  };
  const stop = new AbortController();

  /** The access for one question. */
  const once = () => {
    const sent = { status: 0 };
    let used = false;
    const send: typeof fetch = async (input, init) => {
      if (used) throw new Error("The comparison sends one request for each question");
      used = true;
      run.requests += 1;
      const res = await request(input, init);
      sent.status = res.status;
      return res;
    };
    return { sent, access: { apiKey: options.apiKey, fetch: send } };
  };
  const count = (rate: readonly [number, number]) => (usage: TokenUsage) => {
    run.costUsd += cost(rate, usage.promptTokens, usage.completionTokens);
  };
  const checkCost = () => {
    if (run.costUsd >= MAX_COST) throw new Error(`The run stopped: it cost US$${run.costUsd.toFixed(2)}`);
  };

  const askDecision = async (c: DecisionCase) => {
    const endpoint = resolveAdvancedEndpoint({}, "decision", ref(COMPARED_DECISION_MODEL));
    const { sent, access } = once();
    const adapter = createDecisionAdapter(endpoint, access);
    const answer = await askDecisionModel(adapter, c.message, botsOf(c), {
      signal: stop.signal,
      onUsage: count(DECISION_PRICE),
    }).catch(() => null);
    if (sent.status >= 300) throw new Error(`The Decision Model did not answer ${c.id} (HTTP ${sent.status})`);
    if (!answer) run.failed.push(c.id);
    return answer && Object.fromEntries(answer.map(({ slug, yes }) => [slug, yes]));
  };
  const askBackground = async (c: DecisionCase) => {
    const { sent, access } = once();
    const model = ref(options.background);
    const { adapter } = createModelAdapter({ model, effort: "low" }, resolveModelEndpoint({}, model), access);
    const abortController = new AbortController();
    const abort = () => abortController.abort();
    stop.signal.addEventListener("abort", abort);
    const timer = setTimeout(abort, REQUEST_TIMEOUT_MS);
    let ended = false;
    const slugs = await selectInBackground(adapter, c.message, botsOf(c), {
      abortController,
      onUsage: (usage) => {
        ended = true;
        count(price)(usage);
      },
    })
      .catch(() => null)
      .finally(() => {
        clearTimeout(timer);
        stop.signal.removeEventListener("abort", abort);
      });
    // An error of the vendor can come without an exception. A complete answer always has its token counts.
    if (!ended) throw new Error(`The Background Model did not answer ${c.id} (HTTP ${sent.status || "no answer"})`);
    return slugs;
  };

  const waiting = [...cases];
  const work = async () => {
    for (let c = waiting.shift(); c && !stop.signal.aborted; c = waiting.shift()) {
      checkCost();
      run.answers.background.answers[c.id] = await askBackground(c);
      checkCost();
      run.answers.decision.answers[c.id] = await askDecision(c);
    }
  };
  await Promise.all(
    Array.from({ length: PARALLEL }, () =>
      work().catch((error: unknown) => {
        stop.abort();
        throw error;
      }),
    ),
  );
  return run;
}

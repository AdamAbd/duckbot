import { type AnyEvaluateAdapter, buildBaseUsage, EvaluateError } from "@tanstack/ai";
import { BaseEvaluateAdapter, type EvaluateAdapterResult, type EvaluateOptions } from "@tanstack/ai/adapters";
import { z } from "zod";
import type { ModelEndpoint } from "./model-router";

const tokens = z.number().int().min(0).catch(0);
const DecisionsResponse = z.object({
  usage: z.object({ input_tokens: tokens, output_tokens: tokens }).catch({ input_tokens: 0, output_tokens: 0 }),
  answers: z.record(z.string(), z.unknown()),
});
/** The answer to a yes or no question: the probability of yes. */
const YesNo = z.object({ type: z.literal("noul"), noul: z.number().min(0).max(1) });

/**
 * The Decisions API of OpenRouter for `decide()`. `openRouterDecider` of `@tanstack/ai-openrouter` always calls
 * `openrouter.ai`, so it cannot use AI Gateway or the local emulator. An error never has the text of the provider.
 */
class DecisionAdapter extends BaseEvaluateAdapter<string> {
  readonly name = "openrouter";

  constructor(
    private readonly endpoint: Pick<ModelEndpoint, "baseURL" | "model" | "headers">,
    private readonly access: { apiKey: string; fetch: typeof fetch },
  ) {
    super({}, endpoint.model);
  }

  async evaluate({ model, state, questions, abortSignal }: EvaluateOptions): Promise<EvaluateAdapterResult> {
    const res = await this.access.fetch(`${this.endpoint.baseURL}/decisions`, {
      method: "POST",
      headers: {
        ...this.endpoint.headers,
        authorization: `Bearer ${this.access.apiKey}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({ model, state, questions }),
      // Another host must not get the key.
      redirect: "manual",
      ...(abortSignal ? { signal: abortSignal } : {}),
    });
    if (!res.ok) throw new Error(`Decision request failed: ${res.status}`);
    const body = DecisionsResponse.safeParse(await res.json().catch(() => null));
    if (!body.success) throw new Error("Decision answer is not valid");
    const { input_tokens: promptTokens, output_tokens: completionTokens } = body.data.usage;
    const usage = buildBaseUsage({ promptTokens, completionTokens, totalTokens: promptTokens + completionTokens });
    const answers = z.record(z.string(), YesNo).safeParse(body.data.answers);
    // For example a refusal. The vendor counts these tokens too.
    if (!answers.success) throw new EvaluateError({ message: "No answer", code: "invalid_answer", usage });
    return { model, answers: answers.data, usage };
  }
}

export const createDecisionAdapter = (
  endpoint: Pick<ModelEndpoint, "baseURL" | "model" | "headers">,
  access: { apiKey: string; fetch: typeof fetch },
): AnyEvaluateAdapter => new DecisionAdapter(endpoint, access);

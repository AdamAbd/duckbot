/**
 * A strict local copy of the chat APIs of five vendors. It refuses a request that the vendor refuses because of Effort,
 * tool calls, or thought signatures. Unit tests pass `vendors.fetch`; E2E serves `vendors.handle` over HTTP.
 *
 * The rules come from the pages of the vendors, not from the Model catalog of Duck Bot. Checked on 29 December 2026:
 * - Google: https://aistudio.google.com/docs/thinking and https://aistudio.google.com/docs/thought-signatures
 * - OpenRouter: https://openrouter.ai/docs/guides/best-practices/reasoning-tokens
 * - OpenAI: https://developers.openai.com/api/docs/guides/reasoning
 * - Anthropic: https://platform.claude.com/docs/en/build-with-claude/effort
 */

type Json = Record<string, any>;

export interface VendorCall {
  url: string;
  headers: Headers;
  body: Json;
  /** Why the vendor refused this request. */
  refused: string | null;
}

export type VendorAnswer =
  /** `cut`: the answer stops at the token limit. */
  | { text: string; thinking?: string; cut?: boolean }
  | { calls: Array<{ name: string; input: unknown }> }
  | { status: number; body: unknown }
  /** Status 200, and then an error in the stream. */
  | { streamError: { code: number; message: string } };

const SKIP_SIGNATURE = "skip_thought_signature_validator";
const only = (value: Json, keys: string) => Object.keys(value).find((key) => !keys.split(" ").includes(key));

function googleProblem(model: string, body: Json, issued: Map<string, string>): string | null {
  const extra = only(body, "contents systemInstruction tools toolConfig generationConfig safetySettings");
  if (extra) return `Unknown name "${extra}"`;
  const thinking = body.generationConfig?.thinkingConfig as Json | undefined;
  if (thinking) {
    const unknown = only(thinking, "thinkingLevel thinkingBudget includeThoughts");
    if (unknown) return `Unknown name "${unknown}"`;
    if (model.startsWith("gemini-2.5")) {
      if ("thinkingLevel" in thinking) return "Thinking level is not supported for this model.";
      const [min, max] = /pro/.test(model) ? [128, 32768] : [512, 24576];
      const budget = thinking.thinkingBudget;
      if (!Number.isInteger(budget) || budget < min! || budget > max!)
        return `The thinking budget ${budget} is invalid.`;
    } else if (/^gemini-[12]/.test(model)) return "Thinking is not supported for this model.";
    else {
      if ("thinkingBudget" in thinking) return "Use thinking_level for this model.";
      const levels = model === "gemini-3-pro-preview" ? ["LOW", "HIGH"] : ["LOW", "MEDIUM", "HIGH"];
      if (!levels.includes(thinking.thinkingLevel)) return `Thinking level ${thinking.thinkingLevel} is not supported.`;
    }
  }
  const contents = body.contents as Array<{ role: string; parts: Json[] }>;
  const turn = contents.map((c) => c.role === "user" && c.parts.some((p) => !p.functionResponse)).lastIndexOf(true);
  for (const [i, { role, parts }] of contents.entries()) {
    if (contents[i - 1]?.role === role) return "Roles must alternate.";
    const calls = parts.filter((p) => p.functionCall);
    const answers = (contents[i + 1]?.parts ?? []).filter((p) => p.functionResponse);
    if (role === "model" && calls.length !== answers.length)
      return "The number of function response parts must equal the number of function call parts.";
    for (const p of calls) {
      const signature = p.thoughtSignature as string | undefined;
      if (signature && signature !== SKIP_SIGNATURE && issued.get(signature) !== `${model} ${p.functionCall.name}`)
        return "Thought signature is not valid.";
    }
    if (i > turn && calls[0] && !calls[0].thoughtSignature && !/^gemini-[12]/.test(model))
      return `Function call ${calls[0].functionCall.name} in the ${i}. content block is missing a thought_signature.`;
  }
  return null;
}

const newerOpenAI = (model: string) => /^gpt-(5\.[4-9]|[6-9])/.test(model);
function openaiEfforts(model: string): string[] {
  if (model.startsWith("gpt-5-pro")) return ["high"];
  if (/^gpt-5\.\d-pro/.test(model)) return ["medium", "high", "xhigh"];
  if (/^gpt-(5\.6|6)/.test(model)) return ["none", "low", "medium", "high", "xhigh", "max"];
  return /^(gpt-5|o\d)/.test(model) ? ["low", "medium", "high"] : [];
}

function chatProblem(vendor: "openai" | "openrouter" | "compatible", body: Json): string | null {
  if (vendor === "openrouter") {
    if ("reasoning_effort" in body) return "Unknown parameter: 'reasoning_effort'.";
    if (body.reasoning) {
      if (only(body.reasoning, "effort max_tokens exclude enabled summary")) return "Unknown parameter in 'reasoning'.";
      if (!["max", "xhigh", "high", "medium", "low", "minimal", "none"].includes(body.reasoning.effort))
        return "Invalid value for 'reasoning.effort'.";
    }
  } else {
    if ("reasoning" in body) return "Unknown parameter: 'reasoning'.";
    const effort = body.reasoning_effort as string | undefined;
    const id = String(body.model).replace(/^openai\//, "");
    if (effort && !openaiEfforts(id).includes(effort)) return `Unsupported value: 'reasoning_effort' ${effort}.`;
    if (effort && vendor === "openai" && body.tools?.length && newerOpenAI(id))
      return "Function tools with reasoning_effort are not supported. Use /v1/responses.";
  }
  const open = new Set<string>();
  for (const m of body.messages as Json[]) {
    if (m.role === "tool") {
      if (!open.delete(m.tool_call_id)) return "A tool message must follow its tool call.";
      continue;
    }
    if (open.size > 0) return "Each tool call must have a tool message.";
    for (const c of (m.tool_calls ?? []) as Json[]) {
      const extra = only(c, "id type function");
      if (extra) return `Unknown parameter: 'tool_calls.${extra}'.`;
      if (!/^[\w-]{1,40}$/.test(c.id)) return "Invalid 'tool_calls.id'.";
      open.add(c.id);
    }
  }
  return open.size > 0 ? "Each tool call must have a tool message." : null;
}

function responsesProblem(body: Json): string | null {
  if ("reasoning_effort" in body) return "Unsupported parameter: 'reasoning_effort'.";
  const effort = body.reasoning?.effort as string | undefined;
  return effort && !openaiEfforts(body.model).includes(effort)
    ? `Unsupported value: 'reasoning.effort' ${effort}.`
    : null;
}

function anthropicProblem(body: Json): string | null {
  if ("reasoning_effort" in body || "reasoning" in body) return "Extra inputs are not permitted";
  const effort = body.output_config?.effort as string | undefined;
  const budget = /-(4-5|4-1)(-|$)/.test(body.model);
  if (effort && (budget || !["low", "medium", "high", "xhigh", "max"].includes(effort)))
    return "This model does not support the effort parameter.";
  if (body.thinking?.type === "enabled") {
    if (!budget) return "This model does not support thinking.type.enabled.";
    const tokens = body.thinking.budget_tokens;
    if (!(tokens >= 1024 && tokens < body.max_tokens))
      return "`max_tokens` must be greater than `thinking.budget_tokens`.";
  }
  return null;
}

export function strictVendors(answers: VendorAnswer[] = []) {
  const calls: VendorCall[] = [];
  /** Signature -> Model and tool. */
  const issued = new Map<string, string>();
  let ids = 0;

  const sse = (events: unknown[], done = false) =>
    new Response(events.map((e) => `data: ${JSON.stringify(e)}\r\n\r\n`).join("") + (done ? "data: [DONE]\n\n" : ""), {
      headers: { "content-type": "text/event-stream" },
    });

  const googleAnswer = (model: string, answer: Exclude<VendorAnswer, { status: number }>) => {
    // Google sends this error as JSON without `data:`.
    if ("streamError" in answer)
      return new Response(JSON.stringify({ error: answer.streamError }), {
        headers: { "content-type": "text/event-stream" },
      });
    const parts: Json[][] =
      "calls" in answer
        ? answer.calls.map(({ name, input }, i) => {
            ids += 1;
            // Before Gemini 3, a call has no ID.
            const id = /^gemini-[12]/.test(model) ? {} : { id: `fc${ids}` };
            const part: Json = { functionCall: { ...id, name, args: input } };
            // Only the first of parallel calls has a signature.
            if (i === 0) {
              part.thoughtSignature = btoa(`signature ${ids} ${"x".repeat(60)}`);
              issued.set(part.thoughtSignature as string, `${model} ${name}`);
            }
            return [part];
          })
        : [
            ...(answer.thinking ? [[{ text: answer.thinking, thought: true }]] : []),
            [{ text: answer.text.slice(0, 5) }],
            [{ text: answer.text.slice(5) }],
          ];
    return sse([
      ...parts.map((p) => ({ candidates: [{ content: { role: "model", parts: p }, index: 0 }], modelVersion: model })),
      {
        candidates: [
          {
            content: { role: "model", parts: [{ text: "" }] },
            finishReason: "cut" in answer && answer.cut ? "MAX_TOKENS" : "STOP",
            index: 0,
          },
        ],
        usageMetadata: { promptTokenCount: 11, candidatesTokenCount: 5, thoughtsTokenCount: 2, totalTokenCount: 18 },
      },
    ]);
  };

  const chatAnswer = (model: string, answer: Exclude<VendorAnswer, { status: number }>) => {
    const chunk = (delta: Json, finish: string | null = null) => ({
      id: "gen-1",
      object: "chat.completion.chunk",
      created: 1,
      model,
      choices: [{ index: 0, delta, finish_reason: finish }],
    });
    if ("streamError" in answer)
      return sse([{ ...chunk({ role: "assistant", content: "" }, "error"), error: answer.streamError }], true);
    const deltas: Json[] =
      "calls" in answer
        ? answer.calls.map(({ name, input }, index) => ({
            tool_calls: [
              {
                index,
                id: `call_${(ids += 1)}`,
                type: "function",
                function: { name, arguments: JSON.stringify(input) },
              },
            ],
          }))
        : [
            ...(answer.thinking
              ? [
                  {
                    reasoning: answer.thinking,
                    reasoning_details: [{ type: "reasoning.text", text: answer.thinking, index: 0 }],
                  },
                ]
              : []),
            { role: "assistant", content: answer.text.slice(0, 5) },
            { content: answer.text.slice(5) },
          ];
    return sse(
      [
        ...deltas.map((d) => chunk(d)),
        chunk({}, "calls" in answer ? "tool_calls" : answer.cut ? "length" : "stop"),
        { ...chunk({}), choices: [], usage: { prompt_tokens: 11, completion_tokens: 7, total_tokens: 18 } },
      ],
      true,
    );
  };

  async function handle(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const body = (await request.json()) as Json;
    const google = /\/v1beta\/models\/([^/:]+):streamGenerateContent$/.exec(url.pathname)?.[1];
    const auth = request.headers.get("authorization");
    let refused: string | null;
    if (google) {
      refused =
        url.searchParams.get("alt") !== "sse" || !request.headers.get("x-goog-api-key") || auth
          ? "Wrong request"
          : googleProblem(google, body, issued);
    } else if (url.pathname.endsWith("/messages")) refused = anthropicProblem(body);
    else if (url.pathname.endsWith("/responses")) refused = responsesProblem(body);
    else if (!url.pathname.endsWith("/chat/completions") || !auth) refused = "Wrong request";
    else {
      const openrouter = /openrouter/.test(url.host + url.pathname) || /^(anthropic|google)\//.test(body.model);
      const openai = url.host === "api.openai.com" || url.pathname.includes("/openai/");
      refused = chatProblem(openrouter ? "openrouter" : openai ? "openai" : "compatible", body);
    }
    calls.push({ url: request.url, headers: request.headers, body, refused });
    if (refused)
      return Response.json({ error: { code: 400, message: refused, status: "INVALID_ARGUMENT" } }, { status: 400 });
    const answer = answers.shift() ?? { text: "Hello there" };
    if ("status" in answer)
      return typeof answer.body === "string"
        ? new Response(answer.body, { status: answer.status, headers: { "content-type": "text/html" } })
        : Response.json(answer.body, { status: answer.status });
    if (google) return googleAnswer(google, answer);
    // Duck Bot tests only the request of these two APIs here.
    if (!url.pathname.endsWith("/chat/completions"))
      return Response.json({ error: { message: "No answer here" } }, { status: 404 });
    return chatAnswer(body.model as string, answer);
  }

  return {
    calls,
    answers,
    handle,
    fetch: (async (url, init) => handle(new Request(url, init))) as typeof fetch,
    refusals: () => calls.flatMap((c) => (c.refused ? [c.refused] : [])),
  };
}

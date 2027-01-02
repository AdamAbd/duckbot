/**
 * A strict local copy of the Model APIs of the vendors, and of AI Gateway before them. It refuses a request that the
 * vendor refuses because of Effort, tool calls, or thought signatures, and a path that AI Gateway does not document.
 * Unit tests pass `vendors.fetch`; E2E serves `vendors.handle` over HTTP.
 *
 * The rules come from the pages of the vendors, not from the Model catalog of Duck Bot. Checked on 29 December 2026:
 * - Google: https://aistudio.google.com/docs/thinking and https://aistudio.google.com/docs/thought-signatures
 * - OpenRouter: https://openrouter.ai/docs/guides/best-practices/reasoning-tokens
 * - OpenAI: https://developers.openai.com/api/docs/guides/reasoning
 * - Anthropic: https://platform.claude.com/docs/en/build-with-claude/effort
 * - AI Gateway: https://developers.cloudflare.com/ai-gateway/usage/providers/ and the page of each vendor below it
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

/** The address of the gateway in the tests: `https://gateway.ai.cloudflare.com/v1/acc/gw`, or the same path at localhost. */
const GATEWAY = /^\/v1\/acc\/gw(\/.*)$/;
/** The paths in the documentation of AI Gateway. Not `/compat`: it is deprecated for a call to one Model. */
const GATEWAY_PATHS = [
  // This page replaces the base address of OpenAI, so it has each API.
  /^\/openai\/(chat\/completions|responses|images\/(generations|edits)|audio\/(speech|transcriptions))$/,
  /^\/anthropic\/v1\/messages$/,
  /^\/google-ai-studio\/v1(beta)?\/models\/[^/:]+:\w+$/,
  /^\/openrouter\/chat\/completions$/,
  /^\/elevenlabs\/v1\/text-to-speech\/[\w-]+$/,
];

function gatewayProblem(pathname: string, headers: Headers): string | null {
  const path = GATEWAY.exec(pathname)?.[1];
  const payload = headers.get("cf-aig-collect-log-payload");
  if (!path)
    return [...headers.keys()].some((h) => h.startsWith("cf-aig-")) ? "Only AI Gateway gets its headers." : null;
  if (!GATEWAY_PATHS.some((known) => known.test(path))) return `AI Gateway does not document ${path}.`;
  return payload === "false" ? null : "AI Gateway saves the prompt of this request.";
}

/** 1 x 1 pixel. */
const PNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";

/** The answer of an API that is not a chat. `null`: this path is a chat. */
function mediaAnswer(pathname: string, body: Json): Response | null {
  if (pathname.endsWith("/v4/ai/speech-model")) return Response.json({ audio: "SUQz" });
  if (pathname.endsWith("/v4/ai/transcription-model")) return Response.json({ text: "Hello duck" });
  if (pathname.endsWith("/chat/completions") && body.model === "google/gemini-3.1-flash-image-preview")
    return Response.json({
      choices: [
        {
          message: {
            role: "assistant",
            images: [{ type: "image_url", image_url: { url: `data:image/png;base64,${PNG}` } }],
          },
        },
      ],
      usage: { prompt_tokens: 10, completion_tokens: 12 },
    });
  if (pathname.endsWith("/run/@cf/black-forest-labs/flux-1-schnell"))
    return Response.json({ success: true, result: { image: PNG } });
  if (pathname.endsWith("/run/@cf/openai/whisper-large-v3-turbo"))
    return Response.json({ success: true, result: { text: "Hello duck" } });
  if (pathname.endsWith("/run/@cf/deepgram/aura-2-en"))
    return new Response(new Uint8Array([73, 68, 51]), { headers: { "content-type": "audio/mpeg" } });
  if (/\/(audio\/speech|text-to-speech\/[\w-]+)$/.test(pathname))
    return new Response(new Uint8Array([1, 2, 3]), { headers: { "content-type": "audio/mpeg" } });
  if (pathname === "/v1/realtime/client_secrets")
    return Response.json({ value: "ek_fake", expires_at: Math.floor(Date.now() / 1000) + 300 });
  if (pathname.endsWith("/audio/transcriptions")) return Response.json({ text: "Hello duck" });
  if (/\/images(\/generations|\/edits)?$/.test(pathname))
    return Response.json({ created: 1, data: [{ b64_json: PNG }] });
  if (pathname.endsWith("/interactions"))
    return Response.json({
      status: "completed",
      steps: [{ type: "model_output", content: [{ type: "image", data: PNG }] }],
    });
  if (pathname.endsWith("/decisions"))
    return Response.json({
      answers: Object.fromEntries(Object.keys(body.questions as Json).map((id) => [id, { type: "noul", noul: 0.9 }])),
      usage: { input_tokens: 11, output_tokens: 7 },
    });
  return null;
}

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
      if (/^gemini-(4-neon|4-hydrogen|helium)$/.test(model)) levels.push("XHIGH");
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
  if (/^gpt-5\.(2|3-codex|4|5)(-codex|-mini|-nano)?$/.test(model) && model !== "gpt-5.5-mini")
    return ["none", "low", "medium", "high", "xhigh"];
  return /^(gpt-5|o\d)/.test(model) ? ["low", "medium", "high"] : [];
}
/** `service_tier` of OpenAI and OpenRouter. OpenAI accepts it only for the Models with a Fast price. */
function tierProblem(model: string, body: Json): string | null {
  if (!("service_tier" in body)) return null;
  if (body.service_tier !== "fast") return `Invalid value for 'service_tier': ${body.service_tier}.`;
  const openai =
    /^gpt-(4o|4\.1|5\.4)(-mini)?$|^gpt-(5\.[1235]|5\.3-codex|5\.6-(luna|sol|terra)|6(\.\d)?-(astra|luna|sol|terra)(-healthcare)?)$/;
  return openai.test(model) || /^claude-(opus-5\.5|fable-5\.2)$/.test(model)
    ? null
    : `Fast is not available for ${model}.`;
}

function chatProblem(vendor: "openai" | "openrouter" | "compatible", body: Json): string | null {
  if (vendor === "openrouter") {
    if ("reasoning_effort" in body) return "Unknown parameter: 'reasoning_effort'.";
    if (body.reasoning) {
      if (only(body.reasoning, "effort max_tokens exclude enabled summary")) return "Unknown parameter in 'reasoning'.";
      if (!["max", "xhigh", "high", "medium", "low", "minimal", "none"].includes(body.reasoning.effort))
        return "Invalid value for 'reasoning.effort'.";
    }
    const tier = body.model.startsWith("openai/gpt-4")
      ? "service_tier" in body && "No endpoints found."
      : tierProblem(String(body.model).replace(/^\w+\//, ""), body);
    if (tier) return tier;
  } else {
    if ("reasoning" in body) return "Unknown parameter: 'reasoning'.";
    const effort = body.reasoning_effort as string | undefined;
    if (vendor === "openai" && String(body.model).includes("/")) return `The model '${body.model}' does not exist.`;
    const id = String(body.model).replace(/^openai\//, "");
    const tier = vendor === "openai" ? tierProblem(id, body) : "service_tier" in body && "Unknown parameter.";
    if (tier) return tier;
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
  const tier = tierProblem(body.model, body);
  if (tier) return tier;
  const effort = body.reasoning?.effort as string | undefined;
  return effort && !openaiEfforts(body.model).includes(effort)
    ? `Unsupported value: 'reasoning.effort' ${effort}.`
    : null;
}

function anthropicProblem(body: Json): string | null {
  if ("reasoning_effort" in body || "reasoning" in body) return "Extra inputs are not permitted";
  const effort = body.output_config?.effort as string | undefined;
  if ("service_tier" in body) return "Fast is `speed`.";
  if ("speed" in body && (body.speed !== "fast" || !/^claude-(opus-5-5|(fable|mythos)-5-2)$/.test(body.model)))
    return "speed: this model does not support fast mode.";
  if (effort === "xhigh" && /-4-6(-|$)|mythos-preview/.test(body.model)) return "This model does not support xhigh.";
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

/** The 401 of a gateway that needs authentication, from https://community.cloudflare.com/t/ai-gateway-authentication-failed-401-unauthorized/785119 */
export const GATEWAY_401 = {
  success: false,
  result: [],
  messages: [],
  error: [{ code: 2009, message: "Unauthorized" }],
};

/** `gatewayToken`: AI Gateway needs authentication. */
export function strictVendors(answers: VendorAnswer[] = [], { gatewayToken }: { gatewayToken?: string } = {}) {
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

  const responsesAnswer = (model: string, answer: Exclude<VendorAnswer, { status: number }>) => {
    const response = { id: "resp_1", object: "response", model, output: [] };
    const usage = { input_tokens: 11, output_tokens: 7, total_tokens: 18 };
    if ("streamError" in answer)
      return sse([
        { type: "response.created", response },
        { type: "response.failed", response: { ...response, status: "failed", error: answer.streamError } },
      ]);
    const events: Json[] = [];
    if ("calls" in answer)
      for (const [output_index, { name, input }] of answer.calls.entries()) {
        const id = `fc_${(ids += 1)}`;
        const item = { type: "function_call", id, call_id: `call_${ids}`, name, arguments: "" };
        const args = JSON.stringify(input);
        events.push(
          { type: "response.output_item.added", output_index, item },
          { type: "response.function_call_arguments.delta", output_index, item_id: id, delta: args },
          { type: "response.function_call_arguments.done", output_index, item_id: id, arguments: args },
          { type: "response.output_item.done", output_index, item: { ...item, arguments: args } },
        );
      }
    else
      for (const delta of [answer.text.slice(0, 5), answer.text.slice(5)])
        events.push({ type: "response.output_text.delta", output_index: 0, content_index: 0, item_id: "msg_1", delta });
    const cut = "cut" in answer && answer.cut;
    return sse([
      { type: "response.created", response },
      ...events,
      {
        type: cut ? "response.incomplete" : "response.completed",
        response: {
          ...response,
          status: cut ? "incomplete" : "completed",
          ...(cut ? { incomplete_details: { reason: "max_output_tokens" } } : {}),
          usage,
        },
      },
    ]);
  };

  const anthropicAnswer = (model: string, answer: Exclude<VendorAnswer, { status: number }>) => {
    const blocks: Array<{ block: Json; deltas: Json[] }> =
      "calls" in answer
        ? answer.calls.map(({ name, input }) => ({
            block: { type: "tool_use", id: `toolu_${(ids += 1)}`, name, input: {} },
            deltas: [{ type: "input_json_delta", partial_json: JSON.stringify(input) }],
          }))
        : "text" in answer
          ? [
              {
                block: { type: "text", text: "" },
                deltas: [answer.text.slice(0, 5), answer.text.slice(5)].map((text) => ({ type: "text_delta", text })),
              },
            ]
          : [];
    const stop = "calls" in answer ? "tool_use" : "cut" in answer && answer.cut ? "max_tokens" : "end_turn";
    const events: Json[] = [
      {
        type: "message_start",
        message: {
          id: "msg_1",
          type: "message",
          role: "assistant",
          model,
          content: [],
          stop_reason: null,
          usage: { input_tokens: 11, output_tokens: 1 },
        },
      },
      ...blocks.flatMap(({ block, deltas }, index) => [
        { type: "content_block_start", index, content_block: block },
        ...deltas.map((delta) => ({ type: "content_block_delta", index, delta })),
        { type: "content_block_stop", index },
      ]),
      ...("streamError" in answer
        ? [{ type: "error", error: { type: "overloaded_error", message: answer.streamError.message } }]
        : [
            { type: "message_delta", delta: { stop_reason: stop, stop_sequence: null }, usage: { output_tokens: 7 } },
            { type: "message_stop" },
          ]),
    ];
    // This API gives each event its name.
    return new Response(events.map((e) => `event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`).join(""), {
      headers: { "content-type": "text/event-stream" },
    });
  };

  async function handle(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const form = request.headers.get("content-type")?.startsWith("multipart/form-data");
    const body = (form ? Object.fromEntries(await request.formData()) : await request.json()) as Json;
    const media = mediaAnswer(url.pathname, body);
    const google = /\/v1beta\/models\/([^/:]+):streamGenerateContent$/.exec(url.pathname)?.[1];
    const auth = request.headers.get("authorization");
    let refused = gatewayProblem(url.pathname, request.headers);
    if (refused || media) {
      // The path is wrong, or this file has no more rules for this API.
    } else if (google) {
      refused =
        url.searchParams.get("alt") !== "sse" || !request.headers.get("x-goog-api-key") || auth
          ? "Wrong request"
          : googleProblem(google, body, issued);
    } else if (url.pathname.endsWith("/messages"))
      refused = auth || !request.headers.get("x-api-key") ? "Wrong request" : anthropicProblem(body);
    else if (url.pathname.endsWith("/responses")) refused = responsesProblem(body);
    else if (!url.pathname.endsWith("/chat/completions") || !auth) refused = "Wrong request";
    else {
      const openrouter = /openrouter/.test(url.host + url.pathname) || /^(anthropic|google)\//.test(body.model);
      const openai = url.host === "api.openai.com" || url.pathname.includes("/openai/");
      refused = chatProblem(openrouter ? "openrouter" : openai ? "openai" : "compatible", body);
    }
    calls.push({ url: request.url, headers: request.headers, body, refused });
    if (
      gatewayToken &&
      GATEWAY.test(url.pathname) &&
      request.headers.get("cf-aig-authorization") !== `Bearer ${gatewayToken}`
    )
      return Response.json(GATEWAY_401, { status: 401 });
    if (refused)
      return Response.json({ error: { code: 400, message: refused, status: "INVALID_ARGUMENT" } }, { status: 400 });
    const answer = answers.shift() ?? { text: "Hello there" };
    if (media && !("status" in answer)) return media;
    if ("status" in answer) {
      // Two SDKs send the request again. With this header, they do not wait.
      const headers = { "retry-after-ms": "1" };
      return typeof answer.body === "string"
        ? new Response(answer.body, { status: answer.status, headers: { ...headers, "content-type": "text/html" } })
        : Response.json(answer.body, { status: answer.status, headers });
    }
    if (google) return googleAnswer(google, answer);
    if (url.pathname.endsWith("/responses")) return responsesAnswer(body.model as string, answer);
    if (url.pathname.endsWith("/messages")) return anthropicAnswer(body.model as string, answer);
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

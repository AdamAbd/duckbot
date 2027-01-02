import type { ModelRef } from "@duckbot/domain";
import { decideGroupBots } from "../groups/decide-bots";
import { gatewayFetch } from "../turn/ai-gateway";
import { createDecisionAdapter } from "../turn/decision-model";
import {
  createModelAdapter,
  resolveAdvancedEndpoint,
  resolveModelEndpoint,
  type ModelCall,
  type RouterConfig,
} from "../turn/model-router";
import { makePicture, PictureMemory, type PictureJob } from "../turn/pictures";
import { runTurn } from "../turn/run-turn";
import { speak } from "../turn/speech";
import { liveToken } from "../turn/live-token";
import { transcribe } from "../turn/transcription";

/**
 * Send one very small Model call with the code of Duck Bot: its route, its adapter, and its headers. The unit tests
 * give a strict local vendor as `request`, and the live test of the owner gives the real `fetch`.
 */
export async function sendTestCall(
  call: ModelCall,
  ref: ModelRef,
  options: {
    config: RouterConfig;
    apiKey: string;
    base?: string | undefined;
    voice?: string;
    source?: PictureJob["source"];
  },
  request: typeof fetch,
): Promise<void> {
  const { config, apiKey, base, voice = "voice1", source } = options;
  const access = { apiKey, fetch: gatewayFetch(config, request) };
  const { signal } = new AbortController();
  const onUsage = () => {};
  if (call === "chat") {
    const routed = createModelAdapter({ model: ref, effort: "low" }, resolveModelEndpoint(config, ref, base), access);
    const { status } = await runTurn(
      { userId: "u", botId: "b", threadId: "t", runId: "run_test_call", botName: "Bot" },
      {
        models: [{ ...routed, vendor: ref.vendor }],
        history: [{ role: "user", parts: [{ type: "text", content: "Hi" }] }],
        systemPrompts: ["Answer with one word."],
        abortController: new AbortController(),
        emit: () => {},
        persistAssistant: () => {},
      },
    );
    if (status !== "done") throw new Error(`The chat ended with the status ${status}`);
    return;
  }
  const endpoint = resolveAdvancedEndpoint(config, call, ref, base);
  if (call === "decision") {
    const members = ["a", "b"].map((slug) => ({ slug, name: slug, description: "" }));
    await decideGroupBots(createDecisionAdapter(endpoint, access), "Hi", members, { signal, onUsage });
  } else if (call === "speech") await speak(ref, endpoint, access, "Hi", voice, signal);
  else if (call === "realtime") await liveToken(endpoint, access, signal);
  else if (call === "transcription") await transcribe(ref, endpoint, access, new ArrayBuffer(4), "audio/webm", signal);
  else {
    const job = { prompt: "A duck", signal, onUsage, ...(source ? { source } : {}) };
    await makePicture(ref, endpoint, access, new PictureMemory(), job, async () => {});
  }
}

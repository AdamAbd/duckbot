import { BaseTextAdapter } from "@tanstack/ai/adapters";
import { EventType, type AdapterYieldChunk, type TextOptions } from "@tanstack/ai";
import { z } from "zod";
import type { HarnessTool } from "../tools/types";

export interface LiveAction {
  id: string;
  name?: string;
  args?: Record<string, unknown>;
  stop?: boolean;
}

export function forVoice(tool: HarnessTool) {
  return !["request_secret", "coding_agent", "terminal", "run_skill_script", "delegate_task", "make_pictures"].includes(
    tool.name,
  );
}

export function describeLiveTool({ name, description, inputSchema }: HarnessTool) {
  const schema =
    inputSchema instanceof z.ZodType
      ? z.toJSONSchema(inputSchema, { io: "input", unrepresentable: "any" })
      : inputSchema;
  return { name, description, inputSchema: schema };
}

// Translate one vendor event into a normal chat Turn. Only the server assigns the internal call ID.
// The Realtime Model speaks the result. A continuation never emits another call.
export class LiveActionAdapter extends BaseTextAdapter<
  string,
  Record<string, unknown>,
  readonly ["text"],
  Record<"text" | "image" | "audio" | "video" | "document", unknown>
> {
  readonly name = "duckbot-live";
  private dispatched = false;
  constructor(private readonly action?: LiveAction) {
    super({}, "realtime");
  }
  async structuredOutput(): Promise<never> {
    throw new Error("No structured output during a Live Call.");
  }
  async *chatStream(options: TextOptions): AsyncIterable<AdapterYieldChunk> {
    const model = this.model;
    const runId = options.runId ?? crypto.randomUUID();
    const threadId = options.threadId;
    yield { type: EventType.RUN_STARTED, model, runId, threadId, timestamp: Date.now() };
    if (!this.action?.name || this.dispatched) {
      yield { type: EventType.RUN_FINISHED, model, runId, threadId, finishReason: "stop", timestamp: Date.now() };
      return;
    }
    this.dispatched = true;
    const toolCallId = "voice_" + crypto.randomUUID();
    yield {
      type: EventType.TOOL_CALL_START,
      model,
      toolCallId,
      toolCallName: this.action.name,
      index: 0,
      timestamp: Date.now(),
    };
    yield {
      type: EventType.TOOL_CALL_ARGS,
      model,
      toolCallId,
      delta: JSON.stringify(this.action.args ?? {}),
      timestamp: Date.now(),
    };
    yield { type: EventType.TOOL_CALL_END, model, toolCallId, timestamp: Date.now() };
    yield { type: EventType.RUN_FINISHED, model, runId, threadId, finishReason: "tool_calls", timestamp: Date.now() };
  }
}

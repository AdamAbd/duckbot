import type { HarnessTool, ToolRuntime } from "../tools/types";
import type { StartSurfaceRunInput, StartSurfaceRunResult } from "../team/surface";

type Identity = { userId: string; botId: string };
type Message = Omit<StartSurfaceRunInput, "kind"> & { eventId: string; newThread?: boolean };
type StartRun = (userId: string, botId: string, input: StartSurfaceRunInput) => Promise<StartSurfaceRunResult>;

/** Only the server selects the identity and the Approval text. A Surface cannot grant permission. */
export interface MessagingAdapter<Input, Owner extends Identity, Outbound, Failure = null> {
  name: string;
  identity(input: Input): Promise<Owner | Failure>;
  receive(input: Input, owner: Owner): Promise<Message | Failure>;
  approval(input: Outbound): string;
  send(input: Outbound, ctx: ToolRuntime): Promise<unknown>;
}

export async function eventRunId(scope: string, eventId: string): Promise<string> {
  const key = new TextEncoder().encode(JSON.stringify([scope, eventId]));
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", key));
  return `run_${[...hash].map((b) => b.toString(16).padStart(2, "0")).join("")}`;
}

export async function receiveMessage<Input, Owner extends Identity, Failure extends { status: string } | null = null>(
  adapter: Pick<MessagingAdapter<Input, Owner, never, Failure>, "name" | "identity" | "receive">,
  input: Input,
  port: { startRun: StartRun },
) {
  const owner = await adapter.identity(input);
  if (!owner || "status" in owner) return owner;
  const message = await adapter.receive(input, owner);
  if (!message || "status" in message) return message;
  const { eventId, newThread, ...work } = message;
  const { userId, botId } = owner;
  const runId = work.runId ?? (await eventRunId(JSON.stringify([adapter.name, botId]), eventId));
  const result = await port.startRun(userId, botId, { ...work, runId, kind: work.email ? "email" : "messaging" });
  return { ...result, userId, botId, newThread: newThread ?? false, threadId: work.threadId, targetId: work.targetId };
}

/** Use the normal Policy Gate, ApprovalStore and tool output redaction for every adapter. */
export function messagingTool<Outbound>(
  adapter: Pick<MessagingAdapter<never, Identity, Outbound>, "approval" | "send">,
  tool: Pick<HarnessTool<Outbound>, "name" | "description" | "inputSchema" | "label">,
): HarnessTool<Outbound> {
  return {
    ...tool,
    source: "builtin",
    actionClass: "send",
    alwaysAsk: true,
    summary: (input) => adapter.approval(input),
    execute: (input, ctx) => adapter.send(input, ctx),
  };
}

/** Only a provider refusal before acceptance can request another attempt. */
export class TemporaryRefusal extends Error {
  constructor(readonly retryAfterMs = 0) {
    super("The service refused the message. Try again later.");
  }
}

export async function deliverMessage<T>(
  send: () => Promise<T>,
  signal?: AbortSignal,
  wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)),
): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    signal?.throwIfAborted();
    try {
      return await send();
    } catch (error) {
      if (!(error instanceof TemporaryRefusal) || attempt >= 2 || error.retryAfterMs > 5000) throw error;
      await wait(Math.max(1000 * 2 ** attempt, error.retryAfterMs));
    }
  }
}

import {
  chat,
  EventType,
  fromSpecTokenUsage,
  type AnyTextAdapter,
  type StreamChunk,
  type TokenUsage,
} from "@tanstack/ai";
import { SecretLedger } from "../permissions/redaction";
import { safeSkillText } from "../skills/safety";

export type Example = { question: string; expected: string; fixture: string };
export const failedExample = { answer: "Could not get a safe answer.", passed: false };

// A fresh text call has no tool registry, App credentials, history, Memory or action dispatcher.
export async function testExample(
  adapter: AnyTextAdapter,
  instructions: string,
  example: Example,
  values: string[],
  record?: (usage: TokenUsage) => void,
) {
  const ledger = new SecretLedger();
  ledger.addAll(values);
  const safe = (text: string) => safeSkillText(text, ledger);
  if (![instructions, ...Object.values(example)].every(safe)) return failedExample;
  const abortController = new AbortController();
  const timeout = setTimeout(() => abortController.abort(), 30000);
  try {
    const stream = chat({
      adapter,
      threadId: crypto.randomUUID(),
      debug: false,
      abortController,
      tools: [],
      systemPrompts: [
        instructions,
        "Only use this sample data for Apps. Describe actions without executing them.\n" + example.fixture,
      ],
      messages: [{ role: "user", content: example.question }],
    }) as AsyncIterable<StreamChunk>;
    let answer = "";
    let finished = false;
    for await (const chunk of stream) {
      if (chunk.type === EventType.RUN_ERROR || chunk.type === EventType.TOOL_CALL_START) return failedExample;
      if (chunk.type === EventType.TEXT_MESSAGE_CONTENT) answer += chunk.delta;
      if (answer.length > 8000) return failedExample;
      if (chunk.type === EventType.RUN_FINISHED) {
        finished = true;
        const usage = Array.isArray(chunk.usage) ? fromSpecTokenUsage(chunk.usage) : chunk.usage;
        if (usage) record?.(usage);
      }
    }
    if (!finished || !answer.trim() || !safe(answer)) return failedExample;
    return { answer, passed: answer.toLowerCase().includes(example.expected.toLowerCase()) };
  } catch {
    return failedExample;
  } finally {
    clearTimeout(timeout);
    abortController.abort();
  }
}

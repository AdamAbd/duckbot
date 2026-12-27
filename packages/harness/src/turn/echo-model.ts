import { ECHO_MODEL_ID, GROUP_ROUTING_PREFIX } from "@duckbot/domain";
import { echoOpenUi } from "../genui";
import type { AnyTextAdapter, ModelMessage } from "@tanstack/ai";
import { FakeTextAdapter, type FakeResponse } from "@tanstack/ai/testing";

/**
 * Echo Model (monorepo.md "Harness E2E"): a deterministic Model for development and E2E only.
 * It needs no BYOK Key and no network. It answers from the newest User text(s):
 *
 * | Probe                     | Model output                                                     |
 * | ------------------------- | ---------------------------------------------------------------- |
 * | `/tool <name> [json]`     | One call of tool `<name>` with the JSON input (default `{}`).    |
 * | `/identity`               | Progress text, then a call to `get_current_model`.                |
 * | `/read [q]`               | `echo_read` (read).                                              |
 * | `/send <to> [text]`       | `echo_send` (send: asks under "Ask for changes").                |
 * | `/tasksend <id> <to>`     | `claim_task`, then `echo_send` in the same Run.                  |
 * | `/delete <id>`            | `echo_delete` (destructive: always asks).                        |
 * | `/fail`                   | `echo_fail` (tool error: Worked Trace error badge).              |
 * | `/slowstep [seconds]`     | `slow_step` (default 3 s): use it to test steer and Stop.        |
 * | `/secret <NAME> [host]`   | `request_secret` (masked card).                                  |
 * | `/canary <NAME> [host]`   | `echo_secret` (tool output holds the Secret: tests redaction).   |
 * | `/app <query>`            | `find_app_tools`.                                                |
 * | `/useapp <SLUG> [json]`   | `use_app_tool`.                                                  |
 * | `/memory <text>`          | `remember` (only when the Memory component registers it).        |
 * | `/think <text>`           | Thinking text, then `Echo: <text>`.                              |
 * | `/emoji <emoji>`          | Only that text: one emoji becomes a reaction of the Bot.         |
 * | `/loop`                   | The same `echo_read` call 7 times (loop guard blocks the 6th).   |
 * | `Email from …` + `/probe`  | The first `/probe` line of an Email Run body (M8 E2E).           |
 * | Transcript + `/probe`     | The last line of a Group or Channel transcript, from the User.    |
 * | `Group routing: …`        | JSON array of the Bots whose name or slug the User message says. |
 * | anything else             | `Echo: <all User texts since the last Bot reply>`.               |
 *
 * After a tool result, the Echo Model answers `Done: <tool result>` (redacted by the harness).
 * Steer: User messages injected during a turn appear in the next answer.
 */

export { ECHO_MODEL_ID };

/** `ECHO_MODEL=on` enables the Echo Model. Never in production. */
export function echoModelEnabled(env: { ECHO_MODEL?: string; ENVIRONMENT?: string }): boolean {
  return env.ECHO_MODEL === "on" && env.ENVIRONMENT !== "production";
}

function contentText(m: ModelMessage): string {
  if (typeof m.content === "string") return m.content;
  if (!Array.isArray(m.content)) return "";
  return m.content.map((p) => (p.type === "text" ? p.content : "")).join("");
}

function parseJson(text: string | undefined): Record<string, unknown> {
  if (!text) return {};
  try {
    const v = JSON.parse(text) as unknown;
    return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : { value: v };
  } catch {
    return { text };
  }
}

/** Decide one Echo Model answer from the request messages. Exported for unit tests. */
export function echoResponse(messages: ReadonlyArray<ModelMessage>, callIndex: number): FakeResponse {
  const last = messages[messages.length - 1];
  // Texts of User messages after the last assistant message with text (steer messages included).
  const userTexts: string[] = [];
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    const m = messages[i]!;
    if (m.role === "user") userTexts.unshift(contentText(m));
    else if (m.role === "assistant" && contentText(m)) break;
  }
  const loopCount = messages.filter(
    (m) => m.role === "assistant" && m.toolCalls?.some((c) => c.function.name === "echo_read"),
  ).length;
  // The newest `/probe` wins: a stopped turn leaves no Bot text, so older texts can still be here.
  const newestText = userTexts[userTexts.length - 1]?.trim() ?? "";
  // Email Runs wrap the body in an `Email from …` header: the first `/probe` line of the body counts.
  const newest = newestText.startsWith("Email from ")
    ? (newestText
        .split("\n")
        .find((l) => l.startsWith("/"))
        ?.trim() ?? newestText)
    : newestText;
  // Group and Channel Runs send a transcript: the probe is the last line, after the speaker and `@mentions`.
  const inSurface = /(?:^|\n)User: (?:@\S+ )*(\/[^\n]*)$/.exec(newest)?.[1];
  const firstUser = inSurface ?? (newest.startsWith("/") ? newest : (userTexts[0]?.trim() ?? ""));

  if (last?.role === "tool") {
    if (firstUser.startsWith("/loop") && loopCount < 7) {
      return { toolCalls: [{ name: "echo_read", input: { q: "loop" } }] };
    }
    const answered = messages.filter((m) => m.role === "assistant").at(-1)?.toolCalls?.[0]?.function.name;
    if (firstUser.startsWith("/tasksend") && answered === "claim_task") {
      const to = firstUser.split(/\s+/)[2] ?? "someone@example.com";
      return { toolCalls: [{ name: "echo_send", input: { to, text: "Hello" } }] };
    }
    let lastAssistant = 0;
    messages.forEach((m, i) => {
      if (m.role === "assistant") lastAssistant = i;
    });
    const results = messages
      .slice(lastAssistant)
      .filter((m) => m.role === "tool")
      .map((m) => contentText(m));
    const steer = userTexts.length > 1 ? ` | Read: ${userTexts.slice(1).join(" / ")}` : "";
    return { text: `Done: ${results.join(" ; ")}${steer}` };
  }

  if (newest.startsWith("Dreaming review")) return { text: echoDreamPlan(newest) };
  if (newest.startsWith(GROUP_ROUTING_PREFIX)) return { text: echoGroupRouting(newest) };

  const text = firstUser;
  const [cmd = "", ...rest] = text.split(/\s+/);
  const arg = rest.join(" ");
  const call = (name: string, input: Record<string, unknown>): FakeResponse => ({
    toolCalls: [{ name, input, id: `echo_${callIndex}_${crypto.randomUUID().slice(0, 8)}` }],
  });
  switch (cmd) {
    case "/identity":
      return { text: "Checking my model.", ...call("get_current_model", {}) };
    case "/tool": {
      const [name = "echo_read", ...json] = rest;
      return call(name, parseJson(json.join(" ")));
    }
    case "/read":
      return call("echo_read", { q: arg || "status" });
    case "/send": {
      const [to = "someone@example.com", ...body] = rest;
      return call("echo_send", { to, text: body.join(" ") || "Hello" });
    }
    case "/tasksend":
      return call("claim_task", { taskId: rest[0] ?? "" });
    case "/delete":
      return call("echo_delete", { id: arg || "item-1" });
    case "/fail":
      return call("echo_fail", {});
    case "/slowstep":
      return call("slow_step", { seconds: Math.min(60, Math.max(0, Number(arg) || 3)) });
    case "/secret": {
      const [name = "EXAMPLE_API_KEY", host = "api.example.com"] = rest;
      return call("request_secret", {
        name,
        purpose: `Needed to call ${host}`,
        host,
        header: "authorization",
        scheme: "Bearer ",
      });
    }
    case "/canary": {
      const [name = "CANARY_KEY", host = "api.example.com"] = rest;
      return call("echo_secret", { name, url: `https://${host}/v1/check` });
    }
    case "/app":
      return call("find_app_tools", { query: arg || "send an email" });
    case "/useapp": {
      const [slug = "GMAIL_FETCH_EMAILS", ...json] = rest;
      return call("use_app_tool", { slug, arguments: parseJson(json.join(" ")) });
    }
    case "/memory":
      return call("remember", { content: arg || "The User likes short replies." });
    case "/loop":
      return call("echo_read", { q: "loop" });
    case "/openui":
      return { text: echoOpenUi(arg) };
    case "/emoji":
      return { text: arg };
    case "/think":
      return { thinking: `Thinking about: ${arg}`, text: `Echo: ${arg}` };
    default:
      return { text: `Echo: ${userTexts.join(" / ")}` };
  }
}

class EchoTextAdapter extends FakeTextAdapter<typeof ECHO_MODEL_ID> {
  override async *chatStream(options: Parameters<FakeTextAdapter<typeof ECHO_MODEL_ID>["chatStream"]>[0]) {
    this.setResponses([({ request, state }) => echoResponse(request.messages, state.callCount)]);
    yield* super.chatStream(options);
  }
}

/** The Echo Model adapter (`fakeText()` with a scripted answer per call). */
export function echoModel(options: { tokensPerSecond?: number } = {}): AnyTextAdapter {
  return new EchoTextAdapter(ECHO_MODEL_ID, {
    tokensPerSecond: options.tokensPerSecond ?? 400,
  }) as unknown as AnyTextAdapter;
}

/**
 * Deterministic Dreaming plan for development and E2E: every User message that states a
 * preference (remember, prefer, always, never, I like) becomes one Long-term Memory; "my name is
 * X" becomes a Profile Proposal. Known memories are not added again.
 */
export function echoDreamPlan(prompt: string): string {
  const known = new Set(
    prompt
      .split("\n")
      .filter((l) => /^- \(([^)]+)\) /.test(l))
      .map((l) =>
        l
          .replace(/^- \([^)]+\) /, "")
          .trim()
          .toLowerCase(),
      ),
  );
  const ops: Array<Record<string, unknown>> = [];
  for (const line of prompt.split("\n")) {
    const m = /^- \[message\] [^(]*\((.*)\)$/.exec(line.trim());
    const said = m?.[1]?.trim();
    if (!said || said.startsWith("/")) continue;
    const name = /\bmy name is ([A-Za-z][A-Za-z .'-]{0,60})/i.exec(said);
    if (name) {
      ops.push({ op: "propose-profile", key: "Name", value: name[1]!.trim(), reason: "You told me your name." });
      continue;
    }
    if (/\b(remember|prefer|always|never|i like)\b/i.test(said) && !known.has(said.toLowerCase())) {
      known.add(said.toLowerCase());
      ops.push({ op: "add", content: said, reason: "You said this today." });
    }
  }
  return JSON.stringify({ ops, summary: "" });
}

/**
 * Deterministic `auto` Responder Mode routing for development and E2E: the Bots whose slug or
 * name appears in the User message (without `@`), else the first Bot listed.
 */
export function echoGroupRouting(prompt: string): string {
  const lines = prompt.split("\n");
  const at = lines.indexOf("User message:");
  const message = (at >= 0 ? lines.slice(at + 1).join("\n") : "").toLowerCase();
  const bots = lines
    .map((l) => /^- ([a-z0-9-]+): ([^(]+?)(?: \(.*\))?$/.exec(l))
    .filter((m): m is RegExpExecArray => m !== null)
    .map((m) => ({ slug: m[1]!, name: m[2]!.trim().toLowerCase() }));
  const picked = bots.filter((b) => message.includes(b.slug) || message.includes(b.name)).map((b) => b.slug);
  return JSON.stringify(picked.length > 0 ? picked : bots.slice(0, 1).map((b) => b.slug));
}

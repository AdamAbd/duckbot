import { describe, expect, it } from "vite-plus/test";
import { parseClientFrame } from "./ws-hub";

const run = (messages: unknown[]) =>
  JSON.stringify({ threadId: "main", runId: "r1", messages, tools: [], context: [], state: {}, forwardedProps: {} });

describe("parseClientFrame", () => {
  it("takes only the newest user message", async () => {
    const f = await parseClientFrame(
      run([
        { id: "1", role: "user", content: "old", parts: [{ type: "text", content: "old" }] },
        { id: "2", role: "assistant", content: "hi", parts: [{ type: "text", content: "hi" }] },
        { id: "3", role: "user", content: "new", parts: [{ type: "text", content: "new" }] },
      ]),
    );
    expect(f).toMatchObject({ kind: "run", threadId: "main", runId: "r1", text: "new" });
  });
  it("parses abort frames", async () => {
    expect(await parseClientFrame(JSON.stringify({ type: "abort", runId: "r1" }))).toEqual({
      kind: "abort",
      runId: "r1",
    });
  });
  it("rejects junk", async () => {
    expect((await parseClientFrame("not json")).kind).toBe("invalid");
    expect((await parseClientFrame(run([]))).kind).toBe("invalid");
  });
});

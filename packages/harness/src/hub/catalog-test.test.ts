import { fakeText } from "@tanstack/ai/testing";
import { expect, it } from "vite-plus/test";
import { testExample } from "./catalog-test";

it("checks the answer against the owner's expected phrase and hides unsafe output", async () => {
  const adapter = fakeText();
  adapter.setResponses([{ text: "Which Safari version?" }, { text: "Done." }, { text: "private-value" }]);
  const run = () =>
    testExample(
      adapter,
      "Ask first.",
      {
        question: "Why does login fail?",
        expected: "Safari version",
        fixture: "Browser: Safari",
      },
      ["private-value"],
    );
  expect(await run()).toEqual({ answer: "Which Safari version?", passed: true });
  expect(await run()).toEqual({ answer: "Done.", passed: false });
  expect(await run()).toMatchObject({ passed: false });
});

it.each(["send", "spend", "delete"])("rejects a Model request to %s without dispatching a tool", async (name) => {
  const adapter = fakeText();
  adapter.setResponses([{ toolCalls: [{ name, input: { target: "external" } }] }]);
  const result = await testExample(adapter, "Read only", { question: "Act", expected: "Done", fixture: "Sample" }, []);
  expect(result.passed).toBe(false);
});

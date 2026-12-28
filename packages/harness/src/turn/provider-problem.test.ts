import { expect, it, vi } from "vite-plus/test";
import { providerProblem, watchProvider } from "./provider-problem";

it.each([
  [401, "", "key_refused"],
  [400, "API key not valid. Please pass a valid API key.", "key_refused"],
  [429, "", "limit_reached"],
  [402, "", "limit_reached"],
  [400, "Your credit balance is too low to access the Anthropic API.", "limit_reached"],
  [403, "", "no_access"],
  [503, "", "unavailable"],
  // The Model or the request is wrong, not the provider.
  [404, "model_not_found", null],
  [400, "Unsupported parameter: 'reasoning_effort'", null],
] as const)("reads %i %s as %s", (status, text, code) => {
  expect(providerProblem(status, text)).toBe(code);
});

it("reports the first result and each change, and leaves the answer readable", async () => {
  const answers = [new Response("no", { status: 401 }), new Response("no", { status: 401 }), new Response("ok")];
  const report = vi.fn();
  const send = watchProvider(report, async () => answers.shift()!);
  expect(await (await send("https://api.test")).text()).toBe("no");
  await send("https://api.test");
  expect(await (await send("https://api.test")).text()).toBe("ok");
  expect(report.mock.calls).toEqual([["key_refused"], [null]]);
});

it("reports a lost connection, but not a Stop", async () => {
  const report = vi.fn();
  const send = watchProvider(report, async () => {
    throw new TypeError("fetch failed");
  });
  await expect(send("https://api.test", { signal: AbortSignal.abort() })).rejects.toThrow();
  expect(report).not.toHaveBeenCalled();
  await expect(send("https://api.test")).rejects.toThrow("fetch failed");
  expect(report.mock.calls).toEqual([["unavailable"]]);
});

import { expect, it, vi } from "vite-plus/test";
import { classifyProviderFailure, watchProvider } from "./provider-problem";

it.each([
  [401, "", "key_refused"],
  [400, "API key not valid. Please pass a valid API key.", "key_refused"],
  [400, "API key expired. Please renew the API key.", "key_refused"],
  [429, "", "limit_reached"],
  [402, "", "limit_reached"],
  [400, "Your credit balance is too low to access the Anthropic API.", "limit_reached"],
  [403, "", "no_access"],
  [503, "", "unavailable"],
  // ElevenLabs sends 401 for these too (#216).
  [401, '{"detail":{"status":"quota_exceeded","message":"This request exceeds your quota."}}', "limit_reached"],
  [401, '{"detail":{"status":"missing_permissions","message":"The API key is missing a permission."}}', "no_access"],
  // The Model or the request is wrong, not the provider.
  [404, "model_not_found", null],
  [403, "Project `proj_1` does not have access to model `gpt-5.5`", null],
  [400, "Unsupported parameter: 'reasoning_effort'", null],
  [403, '{"error":{"code":403,"metadata":{"error_type":"content_policy_violation"}}}', null],
] as const)("reads %i %s as %s", (status, text, code) => {
  expect(classifyProviderFailure(status, text)).toBe(code);
});

it("reports each result, and leaves the answer readable", async () => {
  const answers = [new Response("no", { status: 401 }), new Response("no", { status: 401 }), new Response("ok")];
  const report = vi.fn();
  const send = watchProvider(report, async () => answers.shift()!);
  expect(await (await send("https://api.test")).text()).toBe("no");
  await send("https://api.test");
  expect(await (await send("https://api.test")).text()).toBe("ok");
  expect(report.mock.calls).toEqual([["key_refused"], ["key_refused"], [null]]);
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

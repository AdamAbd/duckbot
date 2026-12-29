import type { ModelStop } from "@duckbot/domain";
import { describe, expect, it } from "vite-plus/test";
import { isModelGone, stoppedModelText } from "./stopped-model";

const STOPPED: ModelStop = { day: "11 December 2026", stopped: true, soon: true, use: "gpt-6-luna" };
const LATER: ModelStop = { ...STOPPED, stopped: false };

describe("A vendor without the Model", () => {
  it.each([
    ["OpenAI", "404 The model `gpt-5` does not exist or you do not have access to it."],
    ["OpenAI, by code", '404 {"error":{"code":"model_not_found"}}'],
    ["OpenAI, deprecated", "404 The model `gpt-5` has been deprecated, learn more here"],
    ["Anthropic", '404 {"type":"error","error":{"type":"not_found_error","message":"model: claude-sonnet-4-5"}}'],
    ["Google", "404 models/gemini-3-pro is not found for API version v1beta"],
    ["OpenRouter", "400 acme/none is not a valid model ID"],
    ["OpenRouter, no host", "404 No endpoints found for acme/none."],
    ["Workers AI", '410 {"errors":[{"code":5028,"message":"This model was deprecated"}]}'],
    ["Workers AI, unknown", "400 No such model @cf/acme/none"],
  ])("is known from the answer of %s, also without a date", (_name, failure) => {
    expect(isModelGone(failure, null)).toBe(true);
    expect(isModelGone(failure, LATER)).toBe(true);
  });

  it.each([
    "401 Incorrect API key",
    "403 Project does not have access to model gpt-5 (model_not_found)",
    "404 No endpoints found that support tool use",
    "404 page not found",
    "429 Too Many Requests: the model does not exist",
    "503 The model was not found",
    "fetch failed",
  ])("is not the reason for: %s", (failure) => {
    expect(isModelGone(failure, null)).toBe(false);
  });

  it("is the reason for each `not found` after the stop date, and not for a wrong key", () => {
    expect(isModelGone("404 page not found", STOPPED)).toBe(true);
    expect(isModelGone("404 page not found", LATER)).toBe(false);
    // The vendor can still have the Model, so a problem of the key is not about the date.
    for (const failure of ["401 Unauthorized", "403 PERMISSION_DENIED"])
      expect(isModelGone(failure, STOPPED)).toBe(false);
    // Only the first number is the status.
    expect(isModelGone("404 The model `x` does not exist: buy 500 ducks", null)).toBe(true);
  });

  it("has the date only when it passed", () => {
    expect(stoppedModelText("openai", "gpt-5", STOPPED)).toBe(
      "OpenAI stopped gpt-5 on 11 December 2026. Choose a different model.",
    );
    for (const stop of [LATER, null])
      expect(stoppedModelText("openai", "gpt-5", stop)).toBe(
        "OpenAI does not offer gpt-5 now. Choose a different model.",
      );
  });
});

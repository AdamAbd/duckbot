import { MODEL_CATALOG, modelStop, ModelVendor, type ModelRef } from "@duckbot/domain";
import { expect, it } from "vite-plus/test";
import { lastingModels, modelLabel, modelStopText, SUGGESTED_MODELS, VENDOR_STARTER_MODELS } from "./catalog";

/** The day of the check against the vendors. A fixed date, so that this test does not fail later. */
const CHECKED = new Date("2026-12-29T12:00:00Z");

it("has no starter or suggested Model that stops in the next 90 days", () => {
  const found = [VENDOR_STARTER_MODELS, SUGGESTED_MODELS].flatMap((lists) =>
    ModelVendor.options.flatMap((vendor) => (lists[vendor] ?? []).map((model): ModelRef => ({ vendor, model }))),
  );
  expect(found.length).toBeGreaterThan(15);
  expect(found.filter((ref) => modelStop(ref, CHECKED)?.soon)).toEqual([]);
});

it("leaves out a starter Model that the remote catalog stops", () => {
  const file = { "openai/gpt-5.5": { effort: null, stops: { on: "2027-02-01" } } };
  expect(lastingModels("openai", VENDOR_STARTER_MODELS.openai, file, CHECKED)).toEqual(["gpt-6-luna"]);
});

it("tells the stop date and the replacement in one line", () => {
  const line = (model: string, now = CHECKED) => modelStopText({ vendor: "openai", model }, MODEL_CATALOG, now)?.line;
  expect(line("gpt-5-mini")).toBe("Stopped on 11 December 2026. Use GPT-6.1 Terra.");
  expect(line("gpt-4.1")).toBe("Stops on 14 January 2027. Use GPT-6 Luna.");
  expect(line("whisper-1")).toBe("Stops on 26 February 2027. Use GPT Transcribe.");
  expect(line("tts-1", new Date("2027-01-07T00:00:00Z"))).toBe("Stopped on 6 January 2027. Choose ElevenLabs.");
  expect(line("gpt-5.5")).toBeUndefined();
  const file = { "openai/gpt-9": { effort: null, stops: { on: "2027-02-01" } } };
  expect(modelStopText({ vendor: "openai", model: "gpt-9" }, file, CHECKED)?.line).toBe(
    "Stops on 1 February 2027. Choose a different model.",
  );
});

it("has a name for each starter Model of a direct vendor", () => {
  for (const vendor of ["anthropic", "openai", "google", "elevenlabs"] as const)
    for (const id of VENDOR_STARTER_MODELS[vendor]) expect(modelLabel(id)).not.toBe(id);
});

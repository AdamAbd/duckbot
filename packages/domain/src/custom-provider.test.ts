import { describe, expect, it } from "vite-plus/test";
import { modelKey, ModelRef, SlotAssignment, withFavorite } from "./brain";
import {
  CustomModelId,
  CustomProviderName,
  customModel,
  customModelRef,
  providerModelId,
  providerOf,
  withCustomModels,
} from "./custom-provider";
import { MODEL_CATALOG, modelType, supportedEfforts, supportsFast } from "./model-catalog";
import { UpdateVendorInput, withOwnModel } from "./tools";

const A = "custom_aaaaaaaaaaaaaaaa";
const B = "custom_bbbbbbbbbbbbbbbb";

describe("the Model of a custom provider", () => {
  it("has the ID of its provider, and the provider gets only its own Model ID", () => {
    const ref = customModelRef(A, "deepseek-ai/DeepSeek-V4:free");
    expect(ref).toEqual({ vendor: "openai-compatible", model: `${A}/deepseek-ai/DeepSeek-V4:free` });
    expect([providerOf(ref), providerModelId(ref)]).toEqual([A, "deepseek-ai/DeepSeek-V4:free"]);
    // An earlier app reads and sends back the same value.
    expect(ModelRef.parse(ref)).toEqual(ref);
    expect(SlotAssignment.parse({ model: ref }).model).toEqual(ref);
  });

  it("is a different Model at each provider", () => {
    const [a, b] = [customModelRef(A, "llama"), customModelRef(B, "llama")];
    expect(modelKey(a)).not.toBe(modelKey(b));
    expect(withFavorite([a], { model: b, favorite: true })).toEqual([a, b]);
  });

  it("does not change the other providers, or the old one", () => {
    for (const ref of [
      { vendor: "openai-compatible", model: "meta/llama" },
      { vendor: "openrouter", model: `${A}/llama` },
      { vendor: "echo", model: "" },
    ]) {
      expect(customModel(ref)).toBeNull();
      expect([providerOf(ref), providerModelId(ref)]).toEqual([ref.vendor, ref.model]);
    }
  });

  it("has only the levels that the User selected, for this exact Model", () => {
    const { model } = customModelRef(A, "gpt-5.5");
    const catalog = withCustomModels(MODEL_CATALOG, [
      { id: model, effort: ["low", "extra"] },
      { id: `${B}/plain`, effort: [] },
      { id: "gpt-5", effort: ["low"] },
    ]);
    const levels = (id: string) => supportedEfforts({ vendor: "openai-compatible", model: id }, catalog);
    expect(levels(model)).toEqual(["low", "extra"]);
    for (const other of [`${B}/gpt-5.5`, `${B}/plain`, `${A}/GPT-5.5`, `${A}/gpt-5.5:free`, `${A}/gpt-5.5-20260101`])
      expect(levels(other)).toEqual([]);
    expect(supportsFast(customModelRef(A, "gpt-5.5"), catalog)).toBe(false);
    expect(modelType(customModelRef(A, "whisper-1"), catalog)).toBe("chat");
  });

  it("refuses hidden characters in a name and in a Model ID", () => {
    expect(CustomProviderName.parse("  Together AI ")).toBe("Together AI");
    for (const name of ["", "   ", "a\u202Eb", "a\nb", "a\u200Bb", "x".repeat(41)])
      expect(CustomProviderName.safeParse(name).success).toBe(false);
    for (const id of ["", "a b", "a\u202Eb", "x".repeat(177)]) expect(CustomModelId.safeParse(id).success).toBe(false);
    // The longest ID still fits a saved Model.
    expect(ModelRef.safeParse(customModelRef(A, "x".repeat(176))).success).toBe(true);
  });
});

describe("a Model that the User adds by its ID", () => {
  const own = { id: `${A}/own`, enabled: true };

  it("is first, and has room in a full list", () => {
    const full = Array.from({ length: 1000 }, (_, i) => ({ id: `${A}/m${i}`, enabled: i === 999 }));
    const { models } = UpdateVendorInput.parse({ models: withOwnModel(full, own) });
    expect(models).toHaveLength(1000);
    expect(models![0]).toEqual(own);
    expect(models!.slice(-2).map((m) => m.id)).toEqual([`${A}/m997`, `${A}/m999`]);
  });

  it("gets its new levels in its place", () => {
    const other = { id: `${A}/other`, enabled: false };
    const changed = { ...own, effort: ["high" as const] };
    expect(withOwnModel([other, own], changed)).toEqual([other, changed]);
  });
});

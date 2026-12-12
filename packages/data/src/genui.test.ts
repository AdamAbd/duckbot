import { describe, expect, it } from "vite-plus/test";
import { acceptGenUiForm, GenUiFormSubmission } from "./genui";

describe("GenUiFormSubmission", () => {
  it("accepts fields wrapped as { value } and builds one message line", () => {
    const out = acceptGenUiForm({
      formName: "trip",
      fields: { city: { value: "Bali" }, days: { value: 3 }, hotel: { value: true }, tags: { value: ["a", "b"] } },
    });
    expect(out.values).toEqual({ city: "Bali", days: 3, hotel: true, tags: ["a", "b"] });
    expect(out.message).toBe("city: Bali · days: 3 · hotel: Yes · tags: a, b");
  });

  it("refuses unwrapped values, extra keys, bad names, objects and too many fields", () => {
    const bad = [
      { formName: "trip", fields: { city: "Bali" } },
      { formName: "trip", fields: {}, approve: true },
      { formName: "1trip", fields: {} },
      { formName: "trip", fields: { "a b": { value: "x" } } },
      { formName: "trip", fields: { x: { value: { approvalId: "apr_1" } } } },
      { formName: "trip", fields: Object.fromEntries(Array.from({ length: 21 }, (_, i) => [`f${i}`, { value: "x" }])) },
      { formName: "trip", fields: { x: { value: "y".repeat(2001) } } },
    ];
    for (const input of bad) expect(GenUiFormSubmission.safeParse(input).success).toBe(false);
  });
});

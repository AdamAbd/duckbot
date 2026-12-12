import { z } from "zod";

/**
 * Generative UI (OpenUI, Phase 2 M4). A Bot reply may carry one fenced OpenUI Lang block
 * (```openui … ```) that Surfaces render as choice cards and forms. What the User sends back from
 * such a form is ordinary User input: it passes this Zod schema on the server before anything uses
 * it. Approvals and Profile Proposals never come from OpenUI: they render only from the server
 * ApprovalStore (docs/architecture/harness.md "Server source of truth").
 */

const NAME = /^[A-Za-z][A-Za-z0-9_-]{0,39}$/;

/** One field as the OpenUI renderer reports it: wrapped as `{ value }`. */
export const GenUiFieldValue = z.object({
  value: z.union([
    z.string().max(2000),
    z.number().finite(),
    z.boolean(),
    z.array(z.string().max(200)).max(20),
    z.null(),
  ]),
});

export const GenUiFormSubmission = z
  .object({
    formName: z.string().regex(NAME),
    fields: z.record(z.string().regex(NAME), GenUiFieldValue),
  })
  .strict()
  .refine((s) => Object.keys(s.fields).length <= 20, { message: "Too many fields", path: ["fields"] });
export type GenUiFormSubmission = z.infer<typeof GenUiFormSubmission>;

export const GenUiFormResult = z.object({
  formName: z.string(),
  values: z.record(z.string(), z.union([z.string(), z.number(), z.boolean(), z.array(z.string()), z.null()])),
  /** One plain line the Surface sends as the User message (`Field: value · Field: value`). */
  message: z.string(),
});
export type GenUiFormResult = z.infer<typeof GenUiFormResult>;

function show(value: GenUiFormResult["values"][string]): string {
  if (value === null || value === "") return "—";
  if (Array.isArray(value)) return value.join(", ") || "—";
  if (typeof value === "boolean") return value ? "Yes" : "No";
  return String(value).replace(/\s+/g, " ").trim().slice(0, 300);
}

/** Validated values, unwrapped from `{ value }`, plus the message line. Throws on invalid input. */
export function acceptGenUiForm(input: unknown): GenUiFormResult {
  const parsed = GenUiFormSubmission.parse(input);
  const values: GenUiFormResult["values"] = {};
  for (const [name, field] of Object.entries(parsed.fields)) values[name] = field.value;
  const parts = Object.entries(values).map(([name, value]) => `${name}: ${show(value)}`);
  return { formName: parsed.formName, values, message: parts.join(" · ") || parsed.formName };
}

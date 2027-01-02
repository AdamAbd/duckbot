import { CONTEXT_OVERFLOW_CODE } from "@tanstack/ai";

/** Codes that a provider can give. A custom provider can put any text in its code, so a log gets only these. */
const REASONS = new Set([
  CONTEXT_OVERFLOW_CODE,
  "incomplete",
  "incomplete-stream",
  "truncated-stream",
  "server_error",
  "api_error",
  "overloaded_error",
  "timeout_error",
  "rate_limit_exceeded",
  "rate_limit_error",
  "insufficient_quota",
  "credit_balance_exhausted",
  "billing_error",
  "invalid_prompt",
  "invalid_request_error",
  "invalid_api_key",
  "authentication_error",
  "permission_error",
  "not_found_error",
  "model_not_found",
  "unsupported_parameter",
  "invalid_image",
  "invalid_image_format",
  "image_too_large",
  "bio_policy",
  "misalignment_policy_violation",
]);

/**
 * The facts of a failed Model call that are safe in a log: the code, the HTTP status, and the request ID of the
 * provider. Never the message, because it can quote the chat or the key.
 */
export function failureFields(chunk: unknown): { reason: string; httpStatus?: number; requestId?: string } {
  const { code, errorType, status, requestId } = chunk as Record<string, unknown>;
  const known = [code, errorType].find((v): v is string => typeof v === "string" && REASONS.has(v));
  return {
    reason: known ?? (code || errorType ? "other" : "none"),
    ...(typeof status === "number" ? { httpStatus: status } : {}),
    ...(typeof requestId === "string" && /^req_[A-Za-z0-9]{8,64}$/.test(requestId) ? { requestId } : {}),
  };
}

import { OnboardingTransitionError, PolicyRuleError } from "@duckbot/domain";
import { ApprovalNotFoundError, ApprovalStateError } from "../permissions/approval-store";

/**
 * Errors cross Durable Object RPC as plain `Error` with the message only, so the harness puts a
 * code in front: `[conflict] Plain words`. The Worker maps the code to the API error envelope
 * and strips it (`apps/web/src/server/http.ts`). Messages are fixed sentences: never Secret
 * values, never chat text.
 */
export type RpcErrorCode =
  | "bad_request"
  | "unauthorized"
  | "not_found"
  | "conflict"
  | "model_key_missing"
  | "model_stopped"
  | "forbidden";

export const RPC_ERROR =
  /^\[(bad_request|unauthorized|not_found|conflict|model_key_missing|model_stopped|forbidden)\] (.*)$/s;

export function codedError(code: RpcErrorCode, message: string): Error {
  return new Error(`[${code}] ${message}`);
}

/** Convert a known error to a coded one (unknown errors pass through and become `internal`). */
export function toRpcError(error: unknown): unknown {
  if (!(error instanceof Error)) return error;
  if (RPC_ERROR.test(error.message)) return error;
  if (
    error instanceof PolicyRuleError ||
    error instanceof OnboardingTransitionError ||
    error instanceof ApprovalStateError
  ) {
    return codedError("conflict", error.message);
  }
  if (error instanceof ApprovalNotFoundError) return codedError("not_found", "Approval not found");
  if (error.name === "ZodError") return codedError("bad_request", "Invalid request");
  if (error.name === "WebhookVerificationError") return codedError("unauthorized", error.message);
  if (error.name === "ModelKeyMissingError") return codedError("model_key_missing", "Add a Model key first");
  const status = (error as { status?: unknown }).status;
  if (typeof status === "number") {
    if (status === 400) return codedError("bad_request", error.message);
    if (status === 404) return codedError("not_found", error.message);
    return codedError("conflict", error.message);
  }
  return error;
}

/** Run an RPC body and rethrow known errors as coded errors. */
export async function rpc<T>(fn: () => Promise<T> | T): Promise<T> {
  try {
    return await fn();
  } catch (error) {
    throw toRpcError(error);
  }
}

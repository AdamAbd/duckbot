/**
 * The only logging path in the harness and the Worker. Chat contents, Memory contents, and
 * Secret values must never enter Workers Logs or Better Stack (AGENTS.md "Privacy in Logs").
 * Log only IDs, durations, statuses, and byte sizes: every field is checked against an
 * allowlist of keys AND a safe value shape, so a free-text value can never slip through.
 */

const ALLOWED_KEYS = new Set([
  "userId",
  "botId",
  "threadId",
  "runId",
  "messageId",
  "approvalId",
  "secretId",
  "requestId",
  "connectionId",
  "status",
  "code",
  "vendor",
  "route",
  "method",
  "httpStatus",
  "durationMs",
  "bytes",
  "count",
  "attempt",
  "inputTokens",
  "outputTokens",
  "kind",
  "reason",
  "errorName",
  "toolName",
  "toolkit",
  "actionClass",
  "decision",
  "origin",
  "seq",
  "slot",
  "backend",
  "skill",
  "serverId",
  "eventId",
  "sha",
  "phase",
  "step",
  // M5/M6: Bots working together (ids, enums, and counts only).
  "groupId",
  "channelId",
  "toBotId",
  "delegationId",
  "reportId",
  "hop",
  "refusal",
  "trigger",
  "failedSteps",
  "length",
  "paused",
  "mode",
]);

/** IDs, enum-like codes, and route templates. No spaces, so no sentences. */
const SAFE_STRING = /^[A-Za-z0-9:_\-./]{1,128}$/;

export type LogFields = Record<string, unknown>;

export function scrubFields(fields: LogFields): Record<string, string | number | boolean> {
  const out: Record<string, string | number | boolean> = {};
  for (const [key, value] of Object.entries(fields)) {
    if (!ALLOWED_KEYS.has(key)) {
      out[key] = "[redacted]";
      continue;
    }
    if (typeof value === "number" || typeof value === "boolean") out[key] = value;
    else if (typeof value === "string" && SAFE_STRING.test(value)) out[key] = value;
    else out[key] = "[redacted]";
  }
  return out;
}

export type LogLevel = "info" | "warn" | "error";

// Error.name is writable and can contain a Secret even when it looks like an ID.
const ERROR_NAMES = new Set([
  "Error",
  "TypeError",
  "RangeError",
  "SyntaxError",
  "ReferenceError",
  "AbortError",
  "TimeoutError",
  "ZodError",
]);

/** Never read the message, stack or cause of a caught value. */
export function errorFields(error: unknown): { errorName: string } {
  try {
    if (error instanceof Error) {
      const name = error.name;
      if (ERROR_NAMES.has(name)) return { errorName: name };
    }
  } catch {
    // An object can throw on property access.
  }
  return { errorName: "Error" };
}

export function logEvent(level: LogLevel, event: string, fields: LogFields = {}): void {
  const safeEvent = SAFE_STRING.test(event) ? event : "invalid-event";
  const { errorName, ...rest } = fields as LogFields & { errorName?: unknown };
  const line = JSON.stringify({
    event: safeEvent,
    ...scrubFields(rest),
    ...(typeof errorName === "string" && ERROR_NAMES.has(errorName) ? { errorName } : {}),
  });
  // A fresh Error gives Issues a source location without copying the thrown value.
  const trace = level === "error" ? [new Error(safeEvent)] : [];
  // eslint-disable-next-line no-console -- this is the one sanctioned console sink.
  console[level](line, ...trace);
}

/**
 * Replace every known Secret value inside a text (tool output) before storage or display.
 * Also catches the URL-encoded and base64 forms, because tools echo values in those shapes.
 */
export function redactSecrets(text: string, secretValues: ReadonlyArray<string>): string {
  let out = text;
  for (const value of secretValues) {
    if (value.length < 4) continue;
    for (const form of secretForms(value)) out = out.split(form).join("[secret]");
  }
  return out;
}

export function secretForms(value: string): string[] {
  const forms = new Set([value, encodeURIComponent(value), JSON.stringify(value).slice(1, -1)]);
  try {
    forms.add(btoa(value));
  } catch {
    // not Latin-1: no base64 form
  }
  return [...forms].filter((f) => f.length >= 4).sort((a, b) => b.length - a.length);
}

import { LOOP_GUARDS } from "@duckbot/domain";
import { redactSecrets } from "../observability/log";

/**
 * Secret values seen during one work turn (ADR 0008). Every value the harness injects into an
 * outbound request goes in here, and every tool output passes through `redact()` before it
 * reaches the Model, the stream, storage, or logs. The ledger lives only in memory for one turn.
 */
export class SecretLedger {
  private readonly values = new Set<string>();

  add(value: string | null | undefined): void {
    if (value && value.length >= 4) this.values.add(value);
  }

  addAll(values: Iterable<string>): void {
    for (const v of values) this.add(v);
  }

  get size(): number {
    return this.values.size;
  }

  redact(text: string): string {
    return this.values.size === 0 ? text : redactSecrets(text, [...this.values]);
  }

  /** Deep redaction of a JSON-like value (strings anywhere, object keys included). */
  redactValue<T>(value: T): T {
    if (this.values.size === 0) return value;
    return JSON.parse(this.redact(JSON.stringify(value) ?? "null")) as T;
  }
}

/** Serialize a tool output, redact it, and cap its size (harness.md "Cap tool output size"). */
export function toolOutputText(
  value: unknown,
  ledger: SecretLedger,
  max: number = LOOP_GUARDS.maxToolOutputChars,
): string {
  const text = typeof value === "string" ? value : (JSON.stringify(value) ?? "null");
  const redacted = ledger.redact(text);
  return redacted.length > max ? `${redacted.slice(0, max)}…[truncated]` : redacted;
}

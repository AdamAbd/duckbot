import { redactLikelySecrets } from "../memory/memory-store";
import type { SecretLedger } from "../permissions/redaction";

export function safeSkillText(text: string, ledger: SecretLedger) {
  return (
    ledger.redact(text) === text &&
    redactLikelySecrets(text) === text &&
    !/(?:-----BEGIN [^\n]*PRIVATE KEY-----|\bbearer\s+\S+|\b(?:password|api[_-]?key|token|secret)\s*[:=]\s*\S+)/i.test(
      text,
    )
  );
}

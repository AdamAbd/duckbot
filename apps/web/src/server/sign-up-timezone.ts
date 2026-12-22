import { DEFAULT_TIMEZONE, TimeZone } from "@duckbot/domain";

/**
 * Timezone of a new User. Email sign-up sends it in the body. OAuth sign-up sends it in the OAuth
 * state (`additionalData`). Both come from the client: only a valid IANA name is saved.
 */
export function signUpTimezone(...candidates: unknown[]): string {
  for (const value of candidates) {
    const parsed = TimeZone.safeParse(value);
    if (parsed.success) return parsed.data;
  }
  return DEFAULT_TIMEZONE;
}

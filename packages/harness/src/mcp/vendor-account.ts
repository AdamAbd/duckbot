import { z } from "zod";
import { oneLine } from "../apps/composio";
import type { McpOAuthConnection } from "./oauth";

/** Who signed in at the vendor. Both values are null when the vendor does not say it. */
export interface VendorAccount {
  /** The same value for each sign-in of the same account at the same vendor. It holds no readable data. */
  subject: string | null;
  /** An email address, only to show. Personal data and untrusted text. */
  identity: string | null;
}

const NOBODY: VendorAccount = { subject: null, identity: null };

const IdToken = z.object({
  iss: z.string(),
  sub: z.string().min(1).max(255),
  aud: z.union([z.string(), z.array(z.string())]),
  email: z.unknown(),
});

/**
 * Reads the ID token that came with the tokens (#238). It comes directly from the token endpoint over HTTPS, so OpenID
 * Connect permits no check of its signature (Core 3.1.3.7, step 6). Duck Bot asks for no more scopes to get one, and it
 * never guesses the account from the result of a tool.
 */
export async function vendorAccount(
  { tokens, metadata, client }: Pick<McpOAuthConnection, "tokens" | "metadata" | "client">,
  userId: string,
): Promise<VendorAccount> {
  let claims: z.infer<typeof IdToken>;
  try {
    const part = (tokens.id_token ?? "").split(".")[1] ?? "";
    const bytes = Uint8Array.from(atob(part.replaceAll("-", "+").replaceAll("_", "/")), (c) => c.charCodeAt(0));
    claims = IdToken.parse(JSON.parse(new TextDecoder().decode(bytes)));
  } catch {
    return NOBODY;
  }
  const { iss, sub, aud, email } = claims;
  if (iss !== metadata.issuer || ![aud].flat().includes(client.client_id)) return NOBODY;
  const text = new TextEncoder().encode(JSON.stringify([userId, iss, sub]));
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", text));
  return { subject: [...digest].map((b) => b.toString(16).padStart(2, "0")).join(""), identity: oneLine(email) };
}

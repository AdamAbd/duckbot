/** Names that never point to the public internet (RFC 6761, RFC 6762, RFC 8375, and common private suffixes). */
const PRIVATE_SUFFIXES = new Set([
  "localhost",
  "local",
  "internal",
  "intranet",
  "private",
  "corp",
  "home",
  "lan",
  "arpa",
  "test",
  "example",
  "invalid",
  "onion",
  "alt",
]);

/**
 * The normalized form of a public HTTPS address, or `null`. It refuses other protocols, user names
 * and passwords, private names, and every IP address. A Worker cannot request an IP address
 * directly, so this also refuses each unusual IP notation (`https://2130706433`, `https://0x7f.1`).
 *
 * This is a check of the text only. The caller must also check the DNS answer and each redirect.
 */
export function publicHttpsAddress(text: string): string | null {
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" || url.username || url.password) return null;
  const labels = url.hostname.toLowerCase().replace(/\.$/, "").split(".");
  const last = labels[labels.length - 1]!;
  // A last label that is a number makes the name an IPv4 address (WHATWG URL). `[` starts IPv6.
  if (url.hostname.startsWith("[") || /^(\d+|0x[0-9a-f]*)$/.test(last)) return null;
  if (labels.length < 2 || labels.includes("") || PRIVATE_SUFFIXES.has(last)) return null;
  return url.href;
}

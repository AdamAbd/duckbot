import { readFileSync } from "node:fs";

/** One value from `.dev.vars` (local only). Text bindings ignore `.dev.vars`, so dev reads it here. */
export function devVar(name: string): string | undefined {
  try {
    const line = readFileSync(new URL("./.dev.vars", import.meta.url), "utf8")
      .split(/\r?\n/)
      .find((l) => l.startsWith(`${name}=`));
    const value = line
      ?.slice(name.length + 1)
      .trim()
      .replace(/^"(.*)"$/, "$1");
    return value || undefined;
  } catch {
    return undefined;
  }
}

/** Only provider names can enter the client bundle. */
export function authProviders(mode: string, configured = process.env.DUCKBOT_AUTH_PROVIDERS, read = devVar) {
  const selected = configured?.split(",").map((name) => name.trim());
  return ["google", "github"].filter((name) => {
    if (selected) return selected.includes(name);
    if (mode !== "development") return false;
    const prefix = name.toUpperCase();
    return Boolean(read(`${prefix}_CLIENT_ID`) && read(`${prefix}_CLIENT_SECRET`));
  });
}

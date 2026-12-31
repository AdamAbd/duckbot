import { readFileSync } from "node:fs";
import { describe, expect, it } from "vite-plus/test";
import { DEV_API_URL, enabledSocialProviders, normalizeApiUrl, PRODUCTION_API_URL, resolveApiUrl } from "./config";

describe("API base URL", () => {
  it("accepts https anywhere and http only on loopback", () => {
    expect(normalizeApiUrl("https://api.example.dev/x/")).toBe("https://api.example.dev");
    expect(normalizeApiUrl("http://localhost:3000")).toBe("http://localhost:3000");
    expect(normalizeApiUrl("http://127.0.0.1:3001/")).toBe("http://127.0.0.1:3001");
    expect(normalizeApiUrl("http://evil.example")).toBeNull();
    expect(normalizeApiUrl("https://u:p@example.com")).toBeNull();
    expect(normalizeApiUrl("javascript:alert(1)")).toBeNull();
    expect(normalizeApiUrl("")).toBeNull();
    expect(normalizeApiUrl("https://*.example")).toBeNull();
    expect(normalizeApiUrl("https://a;foo")).toBeNull();
    expect(normalizeApiUrl("http://[::1]:3000")).toBe("http://[::1]:3000");
  });

  it("prefers runtime, then build, then the mode default", () => {
    expect(resolveApiUrl({ runtime: "http://localhost:4000", build: "https://b.dev", dev: false })).toBe(
      "http://localhost:4000",
    );
    expect(resolveApiUrl({ runtime: "http://bad.example", build: "https://b.dev", dev: false })).toBe("https://b.dev");
    expect(resolveApiUrl({ dev: false })).toBe(PRODUCTION_API_URL);
    expect(resolveApiUrl({ dev: true })).toBe(DEV_API_URL);
  });

  it("parses the social provider gate", () => {
    expect(enabledSocialProviders(undefined)).toEqual([]);
    expect(enabledSocialProviders("google, github,apple")).toEqual(["google", "github"]);
  });
});

it("permits the official API and relay in a release webview (#369)", () => {
  const origin = resolveApiUrl({ dev: false });
  expect(origin).toBe("https://duckbot.adamabd.id");
  const config = JSON.parse(readFileSync(new URL("../src-tauri/tauri.conf.json", import.meta.url), "utf8"));
  const sources = config.app.security.csp["connect-src"].split(" ");
  expect(sources).toContain(origin);
  expect(sources).toContain(origin.replace("https:", "wss:"));
  expect(sources.some((source: string) => source.endsWith(".workers.dev"))).toBe(false);
});

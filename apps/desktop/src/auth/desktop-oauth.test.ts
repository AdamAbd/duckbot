import { describe, expect, it } from "vite-plus/test";
import { OAUTH_STATE_TTL_MS, OAuthStates, parseAuthCallback } from "./desktop-oauth";

describe("Desktop OAuth deep link", () => {
  it("parses only duckbot://auth/callback with code and state", () => {
    const code = "a".repeat(32);
    expect(parseAuthCallback(`duckbot://auth/callback?code=${code}&state=xyz12345`)).toEqual({
      kind: "code",
      code,
      state: "xyz12345",
    });
    expect(parseAuthCallback(`duckbot://auth/other?code=${code}&state=xyz12345`)).toBeNull();
    expect(parseAuthCallback(`https://auth/callback?code=${code}&state=xyz12345`)).toBeNull();
    expect(parseAuthCallback("duckbot://auth/callback?code=short&state=xyz12345")).toBeNull();
    expect(parseAuthCallback(`duckbot://auth/callback?code=${code}`)).toBeNull();
    expect(parseAuthCallback("not a url")).toBeNull();
  });

  it("parses the server error callback", () => {
    expect(parseAuthCallback("duckbot://auth/callback?error=sign_in_failed&state=xyz12345")).toEqual({
      kind: "error",
      state: "xyz12345",
    });
  });
});

describe("OAuthStates", () => {
  const api = "http://localhost:3000";
  const start = (state: string, origin = api) => `${origin}/api/auth/desktop/start?provider=github&state=${state}`;

  it("accepts a state the app opened, once", () => {
    const states = new OAuthStates(api);
    states.remember(start("abc12345"));
    expect(states.consume("abc12345")).toBe(true);
    expect(states.consume("abc12345")).toBe(false);
  });

  it("rejects unknown states, other origins and other paths", () => {
    const states = new OAuthStates(api);
    states.remember(start("evil1234", "https://evil.example"));
    states.remember(`${api}/other?state=other123`);
    expect(states.consume("evil1234")).toBe(false);
    expect(states.consume("other123")).toBe(false);
    expect(states.consume("never123")).toBe(false);
  });

  it("keeps MCP states separate from browser links, other servers and expired attempts", () => {
    let now = 0;
    const first = new OAuthStates(api, () => now);
    const second = new OAuthStates("https://second.example");
    const state = `app.11111111-1111-4111-8111-111111111111.${"s".repeat(43)}`;
    const link =
      "https://vendor.example/authorize?" + new URLSearchParams({ state, redirect_uri: api + "/api/mcp/callback" });
    first.remember(link);
    expect(first.consumeMcp(state)).toBe(false);
    first.rememberMcp(link);
    second.rememberMcp(link);
    expect(second.consumeMcp(state)).toBe(false);
    expect(first.consume(state)).toBe(false);
    expect(first.consumeMcp(state)).toBe(true);
    expect(first.consumeMcp(state)).toBe(false);
    first.rememberMcp(link);
    now = OAUTH_STATE_TTL_MS;
    expect(first.consumeMcp(state)).toBe(false);
  });

  it("rejects an expired state", () => {
    let now = 0;
    const states = new OAuthStates(api, () => now);
    states.remember(start("old12345"));
    now = OAUTH_STATE_TTL_MS + 1;
    expect(states.consume("old12345")).toBe(false);
  });
});

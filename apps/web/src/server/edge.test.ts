import { describe, expect, it } from "vite-plus/test";
import { apiNotFound, withSecurityHeaders } from "./edge";

const html = () => new Response("<!doctype html><div id=app></div>", { headers: { "content-type": "text/html" } });

describe("edge rules", () => {
  it("adds security headers, and HSTS only over HTTPS (D8)", () => {
    const prod = withSecurityHeaders(new Request("https://duckbot.example/chat"), html());
    expect(prod.headers.get("strict-transport-security")).toContain("max-age=");
    expect(prod.headers.get("content-security-policy")).toContain("frame-ancestors 'none'");
    expect(prod.headers.get("x-frame-options")).toBe("DENY");
    expect(prod.headers.get("x-content-type-options")).toBe("nosniff");
    expect(prod.headers.get("referrer-policy")).toBe("strict-origin-when-cross-origin");
    expect(prod.headers.get("permissions-policy")).toContain("microphone=(self)");
    const dev = withSecurityHeaders(new Request("http://localhost:3000/"), html());
    expect(dev.headers.get("strict-transport-security")).toBeNull();
    // A page that sets its own stricter policy keeps it (shared Reports).
    const report = new Response("x", { headers: { "content-security-policy": "default-src 'none'" } });
    const kept = withSecurityHeaders(new Request("https://duckbot.example/api/r/abc"), report);
    expect(kept.headers.get("content-security-policy")).toBe("default-src 'none'");
  });

  it("sends no referrer from the page of a reset link (#218)", () => {
    const page = withSecurityHeaders(new Request("https://duckbot.example/reset-password"), html());
    expect(page.headers.get("referrer-policy")).toBe("no-referrer");
    expect(page.headers.get("cache-control")).toBe("no-store");
  });

  it("keeps CORS headers and never blocks scripts or connections", () => {
    const api = Response.json({ ok: true }, { headers: { "access-control-allow-origin": "*" } });
    const out = withSecurityHeaders(new Request("https://duckbot.example/api/me"), api);
    expect(out.headers.get("access-control-allow-origin")).toBe("*");
    const csp = out.headers.get("content-security-policy")!;
    expect(csp).not.toMatch(/script-src|connect-src|default-src/);
  });

  it("answers unknown /api/* paths with JSON 404 instead of the app shell (D9)", async () => {
    const res = apiNotFound(new Request("https://duckbot.example/api/does-not-exist"), html());
    expect(res.status).toBe(404);
    expect(await res.json()).toMatchObject({ error: { code: "not_found" } });
    // App pages and real API answers pass through.
    expect(apiNotFound(new Request("https://duckbot.example/chat/x"), html()).status).toBe(200);
    expect(apiNotFound(new Request("https://duckbot.example/api/r/abc"), html()).status).toBe(200);
    const real = Response.json({ ok: true });
    expect(apiNotFound(new Request("https://duckbot.example/api/me"), real)).toBe(real);
  });
});

it("keeps a server failure visible to Issues without returning the HTML error text from an API", async () => {
  const error = new Response("<html>chat-sample</html>", { status: 503, headers: { "content-type": "text/html" } });
  const result = apiNotFound(new Request("https://duckbot.example/api/start"), error);
  expect(result.status).toBe(503);
  expect(await result.json()).toEqual({ error: { code: "internal", message: "Something went wrong" } });
});

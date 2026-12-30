import { expect, it, vi } from "vite-plus/test";
import { servePage } from "./status-page";

const endpoint = "https://duckbot.example/api/admin/analytics/30";
const preflightHeaders = {
  origin: "tauri://localhost",
  "access-control-request-method": "GET",
  "access-control-request-headers": "content-type, authorization",
};

it.each(["tauri://localhost", "http://tauri.localhost", "https://tauri.localhost", "http://localhost:1420"])(
  "answers the same bearer preflight for every API path from %s",
  async (origin) => {
    const handle = vi.fn(() => new Response("private"));
    const check = vi.fn(async () => false);
    for (const url of [endpoint, "https://duckbot.example/api/missing", "https://duckbot.example/api/me"]) {
      const request = new Request(url, { method: "OPTIONS", headers: { ...preflightHeaders, origin } });
      const response = await servePage(request, handle, check);
      expect(response.status).toBe(204);
      expect(response.headers.get("access-control-allow-origin")).toBe(origin);
      expect(response.headers.get("access-control-allow-methods")).toBe("GET");
      expect(response.headers.get("access-control-allow-headers")?.toLowerCase()).toContain("authorization");
      expect(response.headers.has("access-control-allow-credentials")).toBe(false);
      expect(await response.text()).toBe("");
    }
    expect(check).not.toHaveBeenCalled();
    expect(handle).not.toHaveBeenCalled();
    const get = new Request(endpoint, { headers: { origin, authorization: "Bearer test" } });
    expect((await servePage(get, handle, check)).status).toBe(404);
    expect(check).toHaveBeenCalledExactlyOnceWith(get);
    expect(handle).not.toHaveBeenCalled();
  },
);

it("keeps Admin hidden for other origins and ordinary OPTIONS requests", async () => {
  const handle = vi.fn(() => new Response("private"));
  for (const headers of [
    { ...preflightHeaders, origin: "https://tauri.localhost.example" },
    { ...preflightHeaders, "access-control-request-method": "POST" },
    { ...preflightHeaders, "access-control-request-headers": "content-type" },
    { origin: "tauri://localhost" },
  ]) {
    const request = new Request(endpoint, { method: "OPTIONS", headers });
    expect((await servePage(request, handle)).status).toBe(404);
  }
  expect(handle).not.toHaveBeenCalled();
});

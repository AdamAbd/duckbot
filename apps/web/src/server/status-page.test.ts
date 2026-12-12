import { describe, expect, it, vi } from "vite-plus/test";
import { servePage } from "./status-page";

describe("Worker error pages", () => {
  it("hides exception details and failed response bodies on page requests", async () => {
    const request = new Request("https://duckbot.example/desk");
    for (const run of [
      () => {
        throw new Error("private detail");
      },
      () => new Response("private detail", { status: 500 }),
    ]) {
      const response = await servePage(request, run);
      expect(response.status).toBe(500);
      const html = await response.text();
      expect(html).not.toContain("private detail");
      expect(html).toContain("<title>500 · Something went wrong · Duck Bot</title>");
      expect(html).toContain("Try again");
    }
  });

  it("leaves API responses and redirects intact", async () => {
    const json = Response.json({ ok: false }, { status: 500 });
    const run = vi.fn(() => json);
    expect(await servePage(new Request("https://duckbot.example/api/me"), run)).toBe(json);
    const redirect = Response.redirect("https://duckbot.example/sign-in");
    expect(await servePage(new Request("https://duckbot.example/"), () => redirect)).toBe(redirect);
  });
});

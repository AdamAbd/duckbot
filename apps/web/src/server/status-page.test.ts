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

  it.each(["/desktop/signed-in", "/mcp/signed-in"])("shows the page %s, which only the browser has", async (path) => {
    const page = new Response("<p>page</p>", { headers: { "content-type": "text/html" } });
    expect((await servePage(new Request(`https://duckbot.example${path}`), () => page)).status).toBe(200);
  });

  it.each([
    ["duckbot-theme=dark", true],
    ["a=b; duckbot-theme=dark; c=d", true],
    ["duckbot-theme=light", false],
    ["duckbot-theme=%22%3E%3Cscript%3E", false],
    ["", false],
  ])("uses the theme that the application showed last: %j", async (cookie, dark) => {
    for (const path of ["/missing/page", "/500"]) {
      const request = new Request(`https://duckbot.example${path}`, { headers: { cookie } });
      const html = await (await servePage(request, () => new Response("", { status: 404 }))).text();
      expect(/<html[^>]* class="dark"/.test(html)).toBe(dark);
      expect(html).not.toContain("<script");
    }
  });

  it("gives real links, because no client script can handle a button", async () => {
    const links = async (path: string) => {
      const response = await servePage(
        new Request(`https://duckbot.example${path}`),
        () => new Response("", { status: 404 }),
      );
      const html = await response.text();
      expect(html).not.toMatch(/<button|role="button"/);
      return [...html.matchAll(/<a [^>]*?href="([^"]*)"[^>]*>(.*?)<\/a>/g)].map(([, href, inner]) => [
        href,
        inner!.replace(/<svg.*?<\/svg>/g, ""),
      ]);
    };
    expect(await links("/missing/page")).toEqual([["/", "Go home"]]);
    expect(await links("/500")).toEqual([
      ["", "Try again"],
      ["/", "Go home"],
    ]);
  });

  it("leaves API responses and redirects intact", async () => {
    const json = Response.json({ ok: false }, { status: 500 });
    const run = vi.fn(() => json);
    expect(await servePage(new Request("https://duckbot.example/api/me"), run)).toBe(json);
    const redirect = Response.redirect("https://duckbot.example/sign-in");
    expect(await servePage(new Request("https://duckbot.example/"), () => redirect)).toBe(redirect);
  });
});

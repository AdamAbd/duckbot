import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vite-plus/test";
import { catalogFile, listToolkits, toCatalog, updateAppCatalog, type ComposioToolkit } from "./update-app-catalog.ts";

const toolkit = (slug: string, more: Partial<ComposioToolkit> = {}, category = "Developer Tools"): ComposioToolkit => ({
  slug,
  name: slug.toUpperCase(),
  toolkit_type: "api",
  no_auth: false,
  meta: { description: `${slug} does work. It does more.`, categories: [{ id: "x", name: category }] },
  ...more,
});

/** Composio with two pages. It rejects each other key. */
function fakeComposio(pages: ComposioToolkit[][]) {
  const urls: URL[] = [];
  const fetchImpl = async (input: string, init: { headers: Record<string, string> }) => {
    const url = new URL(input);
    urls.push(url);
    if (init.headers["x-api-key"] !== "ck-fake-owner-key") return new Response("{}", { status: 401 });
    const page = Number(url.searchParams.get("cursor") ?? 0);
    return Response.json({ items: pages[page], next_cursor: page + 1 < pages.length ? String(page + 1) : null });
  };
  return { urls, fetchImpl };
}

it("asks Composio for the usage order and reads every page", async () => {
  const { urls, fetchImpl } = fakeComposio([[toolkit("b")], [toolkit("a")]]);
  const items = await listToolkits("ck-fake-owner-key", fetchImpl);
  expect(items.map((t) => t.slug)).toEqual(["b", "a"]);
  expect(urls[0]!.origin + urls[0]!.pathname).toBe("https://backend.composio.dev/api/v3.1/toolkits");
  expect(urls.map((u) => u.searchParams.get("sort_by"))).toEqual(["usage", "usage"]);
});

it("keeps the order, and only Apps that a User can connect", () => {
  const apps = toCatalog(
    [
      toolkit("zeta"),
      toolkit("free", { no_auth: true }),
      toolkit("zeta_mcp", { toolkit_type: "mcp" }),
      toolkit("ZETA"),
      toolkit("alpha", {}, "Team Chat"),
      toolkit("crm", {}, "CRM"),
      toolkit("extra"),
      toolkit("todoist", {}, "Task Management"),
    ],
    3,
  );
  expect(apps).toEqual([
    { toolkit: "zeta", name: "ZETA", category: "developer", description: "zeta does work." },
    { toolkit: "alpha", name: "ALPHA", category: "messages", description: "alpha does work." },
    { toolkit: "crm", name: "CRM", category: null, description: "crm does work." },
    // Past the limit, but it has a text of Duck Bot.
    { toolkit: "todoist", name: "TODOIST", category: "tasks", description: "Add tasks and plan your day" },
  ]);
});

it("uses the text of Duck Bot when it has one, and shortens the other texts", () => {
  const long = { description: `${"word ".repeat(60)}end`, categories: [] };
  const [gmail, other] = toCatalog([toolkit("gmail"), toolkit("other", { meta: long })]);
  expect(gmail!.description).toBe("Sum up threads and draft replies");
  expect(other!.description.length).toBeLessThanOrEqual(120);
  expect(other!.description).toMatch(/word…$/);
});

it("writes one App on each line, without the key", async () => {
  const path = join(mkdtempSync(join(tmpdir(), "app-catalog-")), "catalog.ts");
  const start = ["notion", "gmail", "googledrive", "slack"].map((slug) => toolkit(slug));
  const { fetchImpl } = fakeComposio([start]);
  await updateAppCatalog({ key: "ck-fake-owner-key", path, fetchImpl });
  const text = readFileSync(path, "utf8");
  expect(text).toContain('APP_ORDER: AppOrder = "usage"');
  expect(text.split("\n").filter((line) => line.includes("toolkit:"))).toHaveLength(4);
  expect(text).not.toContain("ck-fake-owner-key");
});

it("changes nothing when Composio rejects the key or the list has no `Start here` App", async () => {
  const path = join(mkdtempSync(join(tmpdir(), "app-catalog-")), "catalog.ts");
  writeFileSync(path, "before");
  const { fetchImpl } = fakeComposio([[toolkit("a")]]);
  const wrong = updateAppCatalog({ key: "ck-wrong", path, fetchImpl });
  await expect(wrong).rejects.toThrow("Composio did not send the list (401)");
  await expect(wrong).rejects.not.toThrow("ck-wrong");
  await expect(updateAppCatalog({ key: "ck-fake-owner-key", path, fetchImpl })).rejects.toThrow("notion");
  expect(readFileSync(path, "utf8")).toBe("before");
});

it("quotes a text from Composio as data", () => {
  const text = catalogFile(
    [{ toolkit: "a", name: 'A"; alert(1); "', category: null, description: "x" }],
    "composio",
    "test",
  );
  expect(text).toContain(String.raw`name: "A\"; alert(1); \""`);
});

import { API } from "@duckbot/data";
import { featureRoutes } from "@duckbot/features";
import { expect, it, vi } from "vite-plus/test";
import { servePage } from "./status-page";
import { apiNotFound } from "./edge";

const paths = [
  ...featureRoutes.map((route) => route.path).filter((path) => path.startsWith("/admin")),
  ...Object.values(API)
    .map((route) => route.path)
    .filter((path) => path.startsWith("/api/admin")),
  "/admin/unknown",
  "/%61dmin",
  "/api/%61dmin/users",
  "/api/admin/unknown",
];

it("requires the same guard on each client route", () => {
  const pages = featureRoutes.filter((route) => route.path.startsWith("/admin"));
  expect(pages.some((route) => route.path === "/admin")).toBe(true);
  for (const page of pages) expect(page.access, page.path).toBe("owner");
});

it.each(paths)("hides %s before any handler runs", async (template) => {
  const path = template.replace(/[:$]\w+/g, "sample");
  const api = path.startsWith("/api/");
  for (const method of ["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"]) {
    const handle = vi.fn(() => new Response("private"));
    const request = new Request("https://duckbot.example" + path, { method });
    const response = apiNotFound(request, await servePage(request, handle));
    expect(response.status).toBe(404);
    expect(handle).not.toHaveBeenCalled();
    if (api || method === "GET" || method === "HEAD") {
      const missing = new Request("https://duckbot.example" + (api ? "/api/missing" : "/missing"), { method });
      const unknown = apiNotFound(
        missing,
        await servePage(missing, () => new Response("", { status: 404, headers: { "content-type": "text/html" } })),
      );
      expect(await response.text()).toBe((await unknown.text()).replace("/api/missing", path));
      expect([...response.headers]).toEqual([...unknown.headers]);
    }
  }
});

const auth = vi.hoisted(() => ({ env: { ADMIN_OWNER_ID: "" }, getSession: vi.fn() }));
vi.mock("./auth", () => ({ getSession: auth.getSession }));
vi.mock("./env", () => ({ env: auth.env }));

it("checks the signed-in User ID again after a setting or session change", async () => {
  const { canOpenAdmin } = await import("./admin");
  const request = new Request("https://duckbot.example/admin");
  const handle = vi.fn(() => new Response("owner page"));
  const status = async () => (await servePage(request, handle, canOpenAdmin)).status;
  auth.getSession.mockResolvedValue({ userId: "user1", user: { email: "owner@example.test", owner: true } });
  for (const setting of ["", "  ", "owner@example.test", "user2", "user1 "]) {
    auth.env.ADMIN_OWNER_ID = setting;
    expect(await status()).toBe(404);
  }
  auth.env.ADMIN_OWNER_ID = "user1";
  expect(await status()).toBe(200);
  auth.getSession.mockResolvedValueOnce(null).mockRejectedValueOnce(new Error("Session unavailable"));
  expect(await status()).toBe(404);
  expect(await status()).toBe(404);
  expect(handle).toHaveBeenCalledTimes(1);
});

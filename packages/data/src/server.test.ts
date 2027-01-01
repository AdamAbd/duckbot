import { expect, it, vi } from "vite-plus/test";
import { checkServer, serverAddress } from "./server";

const ready = {
  ok: true,
  server: "Duck Bot",
  version: "1.4.0",
  minAppVersion: "0.1.0",
  migrations: "current",
  bindings: "ready",
};
it("checks only a bare secure origin without cookies, redirects or a session", async () => {
  for (const value of [
    "http://example.org",
    "https://a.test/path",
    "https://a.test?",
    "https://x@a.test",
    "ftp://localhost",
  ])
    expect(serverAddress(value)).toBeNull();
  expect(serverAddress(" http://localhost:3377/ ")).toBe("http://localhost:3377");
  const probe = vi.fn(async () => Response.json(ready));
  expect(await checkServer("https://a.test", "0.1.0", probe, new AbortController().signal)).toEqual({
    version: "1.4.0",
  });
  expect(probe).toHaveBeenCalledWith("https://a.test/api/health", {
    credentials: "omit",
    redirect: "manual",
    signal: expect.any(AbortSignal),
  });
});

it.each([
  [{ ok: true, version: "0.0.0" }, "Update your server first"],
  [{ ...ready, minAppVersion: "0.10.0" }, "Update Duck Bot first"],
  [{ ...ready, migrations: "missing" }, "Update your server first"],
  [{ ...ready, bindings: "missing" }, "No answer"],
  [{ ...ready, server: "Other" }, "This address is not a Duck Bot server"],
  [{ ...ready, extra: "x".repeat(16384) }, "This address is not a Duck Bot server"],
] as const)("checks the health contract (%#)", async (body, error) => {
  expect(
    await checkServer("https://a.test", "0.1.0", async () => Response.json(body), new AbortController().signal),
  ).toEqual({ error });
});

it("rejects redirects and treats a disconnected server as unavailable", async () => {
  const signal = new AbortController().signal;
  const origin = "https://a.test";
  expect(await checkServer(origin, "0.1.0", async () => Response.redirect("https://b.test"), signal)).toEqual({
    error: "This address is not a Duck Bot server",
  });
  expect(
    await checkServer(
      origin,
      "0.1.0",
      async () => {
        throw new TypeError("offline");
      },
      signal,
    ),
  ).toEqual({ error: "No answer" });
});

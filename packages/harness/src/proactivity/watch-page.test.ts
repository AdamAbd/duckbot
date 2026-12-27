import { createServer, type RequestListener, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";
import { isPublicIp, readWatchPage, WATCH_LIMITS } from "./watch-page";

const servers: Server[] = [];
afterEach(() => {
  for (const s of servers.splice(0)) {
    s.closeAllConnections();
    s.close();
  }
});

/** A real local HTTP server behind public host names. */
async function fakeServer(listener: RequestListener) {
  const server = createServer(listener);
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  const send = vi.fn((async (input: string, init?: RequestInit) => {
    const url = new URL(input);
    return fetch(`http://127.0.0.1:${port}${url.pathname}`, init);
  }) as typeof fetch);
  return { fetch: send, resolveHost: vi.fn(async () => ["93.184.215.14"]) };
}

describe("readWatchPage", () => {
  it("reads a page and follows a public redirect", async () => {
    const deps = await fakeServer((req, res) => {
      if (req.url === "/a") res.writeHead(302, { location: "https://www.example.org/b" }).end();
      else res.end("hello");
    });
    expect(new TextDecoder().decode(await readWatchPage("https://example.org/a", deps))).toBe("hello");
    expect(deps.resolveHost.mock.calls).toEqual([["example.org"], ["www.example.org"]]);
  });

  it.each([
    "http://example.org/",
    "https://127.0.0.1/",
    "https://[::1]/",
    "https://0x7f.1/",
    "//169.254.169.254/latest/meta-data/",
    "https://metadata.google.internal/",
    "https://user:pass@example.org/",
  ])("does not follow a redirect to %s", async (location) => {
    const deps = await fakeServer((_req, res) => res.writeHead(307, { location }).end());
    await expect(readWatchPage("https://example.org/", deps)).rejects.toThrow("not a public HTTPS address");
    expect(deps.fetch).toHaveBeenCalledTimes(1);
  });

  it("checks the DNS answer of each host before the request", async () => {
    const deps = await fakeServer((_req, res) => res.writeHead(302, { location: "https://inside.example.org/" }).end());
    const answers: Record<string, string[]> = {
      "example.org": ["93.184.215.14", "2606:4700::1111"],
      "inside.example.org": ["93.184.215.14", "10.0.0.5"],
      "none.example.org": [],
    };
    const resolveHost = async (host: string) => answers[host]!;
    await expect(readWatchPage("https://example.org/", { ...deps, resolveHost })).rejects.toThrow("not a public host");
    expect(deps.fetch).toHaveBeenCalledTimes(1);
    await expect(readWatchPage("https://none.example.org/", { ...deps, resolveHost })).rejects.toThrow(
      "not a public host",
    );
    expect(deps.fetch).toHaveBeenCalledTimes(1);
  });

  it("stops after too many redirects", async () => {
    const deps = await fakeServer((_req, res) => res.writeHead(302, { location: "/again" }).end());
    await expect(readWatchPage("https://example.org/", deps)).rejects.toThrow("too many redirects");
    expect(deps.fetch).toHaveBeenCalledTimes(WATCH_LIMITS.maxRedirects + 1);
  });

  it("has a time limit for a server that never ends its answer, and for DNS", async () => {
    let closed = false;
    const deps = await fakeServer((req, res) => {
      req.on("close", () => (closed = true));
      res.write("start");
    });
    await expect(readWatchPage("https://example.org/", { ...deps, timeoutMs: 100 })).rejects.toThrow("time limit");
    await vi.waitFor(() => expect(closed).toBe(true));
    const resolveHost = () => new Promise<string[]>(() => {});
    await expect(readWatchPage("https://example.org/", { ...deps, resolveHost, timeoutMs: 20 })).rejects.toThrow(
      "time limit",
    );
  });

  it("has a size limit for a body with no length", async () => {
    let sent = 0;
    const deps = await fakeServer((_req, res) => {
      const more = () => {
        while (!res.destroyed && sent < 50_000_000) {
          sent += 65_536;
          if (!res.write(Buffer.alloc(65_536))) return void res.once("drain", more);
        }
        res.end();
      };
      more();
    });
    await expect(readWatchPage("https://example.org/", deps)).rejects.toThrow("size limit");
    expect(sent).toBeLessThan(50_000_000);
  });
});

describe("isPublicIp", () => {
  it.each(["1.1.1.1", "93.184.215.14", "172.32.0.1", "100.128.0.1", "2606:4700::1111", "2a00:1450:4001::200e"])(
    "permits %s",
    (ip) => expect(isPublicIp(ip)).toBe(true),
  );
  it.each([
    "0.0.0.0",
    "10.1.2.3",
    "100.64.0.1",
    "127.0.0.1",
    "169.254.169.254",
    "172.16.0.1",
    "172.31.255.255",
    "192.168.0.1",
    "198.18.0.1",
    "224.0.0.1",
    "255.255.255.255",
    "256.1.1.1",
    "::",
    "::1",
    "::ffff:10.0.0.1",
    "::ffff:7f00:1",
    "64:ff9b::7f00:1",
    "2001::1",
    "2001:db8::1",
    "2002:7f00:1::",
    "3fff::1",
    "fc00::1",
    "fd00:ec2::254",
    "fe80::1",
    "ff02::1",
    "",
    "cname.example.org",
  ])("refuses %s", (ip) => expect(isPublicIp(ip)).toBe(false));
});

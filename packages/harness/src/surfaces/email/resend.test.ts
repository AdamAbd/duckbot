import { expect, it } from "vite-plus/test";
import { connectDomain } from "./resend";

it("requires Full access before connecting a domain and hides the vendor error", async () => {
  const requests: string[] = [];
  const fake = (async (url, init) => {
    requests.push(url instanceof Request ? url.url : String(url));
    expect(init?.redirect).toBe("manual");
    expect(init?.signal).toBeDefined();
    return Response.json({ name: "restricted_api_key", message: "re_private" }, { status: 401 });
  }) as typeof fetch;
  await expect(connectDomain("re_private", "mail.example.com", fake)).rejects.toThrow(
    /^This key can only send. Make a key with Full access\.$/,
  );
  expect(requests).toEqual(["https://api.resend.com/domains?limit=100"]);
});

it("reuses a domain on a later page and preserves DNS values", async () => {
  const record = {
    record: "DKIM",
    type: "TXT",
    name: "resend._domainkey.mail",
    value: "p=a+/b=",
    ttl: "Auto",
    status: "verified",
  };
  const calls: string[] = [];
  const fake = (async (url, init) => {
    calls.push(init?.method + " " + (url instanceof Request ? url.url : String(url)));
    return Response.json(
      [
        { data: [{ id: "one", name: "example.org" }], has_more: true },
        { data: [{ id: "two", name: "mail.example.com" }], has_more: false },
        { id: "two", name: "mail.example.com", status: "verified", records: [record] },
      ][calls.length - 1],
    );
  }) as typeof fetch;
  await expect(connectDomain("re_private", "mail.example.com", fake)).resolves.toEqual({
    id: "two",
    status: "verified",
    records: [record],
  });
  expect(calls).toEqual([
    "GET https://api.resend.com/domains?limit=100",
    "GET https://api.resend.com/domains?limit=100&after=one",
    "GET https://api.resend.com/domains/two",
  ]);
});

it.each([302, 200])("rejects redirects and oversized results (%s)", async (status) => {
  const fake = (async () => new Response("x".repeat(262145), { status })) as typeof fetch;
  await expect(connectDomain("re_private", "mail.example.com", fake)).rejects.toThrow("Could not connect");
});

it("keeps the same idempotency key on an approved send retry", async () => {
  const { resendSender } = await import("./sender");
  const ids: string[] = [];
  const sender = resendSender({
    apiKey: "re_private",
    fetch: (async (url, init) => {
      expect(url instanceof Request ? url.url : String(url)).toBe("https://api.resend.com/emails");
      ids.push(new Headers(init?.headers).get("Idempotency-Key") ?? "");
      return Response.json({ id: "sent" });
    }) as typeof fetch,
  });
  const mail = {
    from: { email: "bot@mail.example.com", name: "Bot" },
    to: "a@example.org",
    subject: "Hi",
    text: "Hello",
    headers: {},
  };
  await sender.send(mail, "run-call");
  await sender.send(mail, "run-call");
  expect(ids).toEqual(["run-call", "run-call"]);
});

it("shows the Bot name and never lets it add an address or a header", async () => {
  const { resendSender } = await import("./sender");
  const senders: unknown[] = [];
  const sender = resendSender({
    apiKey: "re_private",
    fetch: (async (_url, init) => {
      senders.push((JSON.parse(init?.body as string) as { from: string }).from);
      return Response.json({ id: "sent" });
    }) as typeof fetch,
  });
  for (const name of ["Chief of Staff", 'A" <x@evil.example>, "B\\', "Bot\r\nBcc: x@evil.example", " "])
    await sender.send({
      from: { email: "bot@mail.example.com", name },
      to: "a@example.org",
      subject: "Hi",
      text: "Hello",
      headers: {},
    });
  expect(senders).toEqual([
    '"Chief of Staff" <bot@mail.example.com>',
    '"A\\" <x@evil.example>, \\"B\\\\" <bot@mail.example.com>',
    '"Bot Bcc: x@evil.example" <bot@mail.example.com>',
    "bot@mail.example.com",
  ]);
});

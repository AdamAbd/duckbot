import { createHmac } from "node:crypto";
import { emailLoading } from "./email-loading";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vite-plus/test";
import { openBrowser, type Browser } from "./f1-browser";
import { startServers, type Servers } from "./servers";

/**
 * Phase 2 Wave C (M8): Email Surface and Theme, against real workerd. Inbound mail goes through
 * the local Email Routing endpoint (`POST /cdn-cgi/local/email`) into the Worker `email()`
 * handler. Outbound mail goes to the fake outbox (`EMAIL_PROVIDER=fake`): no real email is sent.
 * The Echo Model answers; a `/tool send_email {…}` line in the email body makes it call the tool.
 * Own ports so it runs next to one other suite.
 */

const SHOTS = process.env["P2C_SHOTS"];
const COS = "chief-of-staff";
let servers: Servers;
let a: Browser;
const email = `p2c-${crypto.randomUUID().slice(0, 8)}@example.test`;
const password = "password-e2e-1";

interface EmailSettingsJson {
  configured: boolean;
  domain: string | null;
  handle: string;
  addresses: { botSlug: string; address: string }[];
  allowedSenders: string[];
  accountEmail: string;
  dailyLimitReached: boolean;
}
interface ApprovalJson {
  id: string;
  toolName: string;
  status: string;
  input: Record<string, unknown>;
}
interface OutboxJson {
  outbox: { to: string; subject: string; text: string; headers: Record<string, string> }[];
  dailyLimit: boolean;
}

function shot(name: string) {
  if (SHOTS) a.screenshot(join(SHOTS, `${name}.png`));
}

/** A same-origin JSON call from the page (cookie session). */
function call<T = unknown>(path: string, method = "GET", body?: unknown): { status: number; body: T } {
  const init =
    body === undefined
      ? `{ method: ${JSON.stringify(method)} }`
      : `{ method: ${JSON.stringify(method)}, headers: { "content-type": "application/json" }, body: ${JSON.stringify(JSON.stringify(body))} }`;
  return a.js(
    `fetch(${JSON.stringify(path)}, ${init}).then(async (r) => ({ status: r.status, body: await r.json().catch(() => null) }))`,
  );
}

async function until<T>(fn: () => T | undefined | null | false, timeoutMs = 45_000, label = "condition"): Promise<T> {
  const end = Date.now() + timeoutMs;
  for (;;) {
    const v = fn();
    if (v !== undefined && v !== null && v !== false) return v;
    if (Date.now() > end) throw new Error(`timed out waiting for ${label}\n${servers.logs().slice(-3000)}`);
    await new Promise((r) => setTimeout(r, 500));
  }
}

/** Deliver one raw RFC 5322 message to the Worker `email()` handler (local Email Routing). */
async function deliver(input: {
  from: string;
  to: string;
  subject: string;
  body: string;
  messageId: string;
  inReplyTo?: string;
}): Promise<Response> {
  const raw = [
    `From: Alex Doe <${input.from}>`,
    `To: ${input.to}`,
    `Subject: ${input.subject}`,
    `Message-ID: <${input.messageId}>`,
    ...(input.inReplyTo ? [`In-Reply-To: <${input.inReplyTo}>`, `References: <${input.inReplyTo}>`] : []),
    `Date: ${new Date().toUTCString()}`,
    "MIME-Version: 1.0",
    "Content-Type: text/plain; charset=utf-8",
    "",
    input.body,
    "",
  ].join("\r\n");
  const url = `${servers.webUrl}/cdn-cgi/local/email?from=${encodeURIComponent(input.from)}&to=${encodeURIComponent(input.to)}`;
  return fetch(url, { method: "POST", headers: { "content-type": "message/rfc822" }, body: raw });
}

const pending = () => call<ApprovalJson[]>(`/api/bots/${COS}/approvals?status=pending`).body ?? [];
const outbox = () => call<OutboxJson>("/api/dev/email").body;

beforeAll(async () => {
  if (SHOTS) mkdirSync(SHOTS, { recursive: true });
  servers = await startServers({ webPort: 3160, emulatePort: 4160, fakePort: 4161 });
  a = openBrowser(`p2c-${process.pid}`);
}, 240_000);

afterAll(() => {
  if (process.env.P2C_LOG) writeFileSync(process.env.P2C_LOG, servers?.logs() ?? "");
  a?.close();
  servers?.stop();
});

let settings: EmailSettingsJson;
let address: string;

describe("M8 Email Surface", () => {
  it("signs up; Settings shows the Bot email address and the account email as an allowed sender", () => {
    a.open(`${servers.webUrl}/sign-up`);
    a.waitText("Create your Duck Bot account", 60_000);
    a.fill("input[name=name]", "Alex Doe");
    a.fill("input[type=email]", email);
    a.fill("input[type=password]", password);
    a.clickButton("Create account");
    a.waitFor(`location.pathname === "/chat/${COS}"`, 30_000);
    expect(
      call("/api/settings/models", "PUT", {
        main: { model: { vendor: "openai", model: "duckbot-echo" }, effort: "medium" },
        background: { model: { vendor: "openai", model: "duckbot-echo" }, effort: "low" },
        backup: null,
      }).status,
    ).toBe(200);
    call("/api/onboarding", "POST", { action: "skip" });
    // New Bots start Read-only (send = deny): the email reply needs "Ask for changes".
    expect(call(`/api/bots/${COS}/policy`, "PATCH", { preset: "ask-for-changes" }).status).toBe(200);
    expect(call("/api/dev/email", "POST", { reset: true }).status).toBe(200);

    const res = call<EmailSettingsJson>("/api/email");
    expect(res.status).toBe(200);
    settings = res.body;
    expect(settings.configured).toBe(true);
    expect(settings.domain).toBe("duckbot.test");
    expect(settings.allowedSenders).toEqual([email.toLowerCase()]);
    address = settings.addresses.find((x) => x.botSlug === COS)!.address;
    expect(address).toBe(`${COS}.${settings.handle}@duckbot.test`);
  });

  it("rejects mail from a sender that is not allowed (no Run, no Approval)", async () => {
    const res = await deliver({
      from: "stranger@example.org",
      to: address,
      subject: "Hi",
      body: `/tool send_email ${JSON.stringify({ to: "stranger@example.org", subject: "x", body: "x" })}`,
      messageId: `stranger-${crypto.randomUUID()}@example.org`,
    });
    // The local endpoint answers 400 with the setReject() reason.
    expect(res.ok).toBe(false);
    expect(await res.text()).toMatch(/not accepted|not allowed|Sender/i);
    await new Promise((r) => setTimeout(r, 1500));
    expect(pending()).toHaveLength(0);
    // Nothing of the refused email is in the chat.
    expect(JSON.stringify(call(`/api/bots/${COS}/messages`).body)).not.toContain("stranger@example.org");
  });

  let firstMessageId: string;
  let approvalId: string;

  it("an allowed email starts an Email Run; send_email waits for Approval (send preview)", async () => {
    firstMessageId = `task-${crypto.randomUUID()}@example.test`;
    const res = await deliver({
      from: email,
      to: address,
      subject: "Weekly report",
      body: [
        "Please send the weekly report to the team.",
        `/tool send_email ${JSON.stringify({ to: email, subject: "Re: Weekly report", body: "Draft report" })}`,
      ].join("\n"),
      messageId: firstMessageId,
    });
    expect(res.ok, await res.clone().text()).toBe(true);
    const approval = await until(
      () => pending().find((p) => p.toolName === "send_email"),
      60_000,
      "send_email approval",
    );
    approvalId = approval.id;
    expect(approval.input).toMatchObject({ to: email, body: "Draft report" });
    // Desk lists it as needs-you.
    await until(
      () =>
        call<{ needsYou: { refId: string }[] }>("/api/desk?type=approval").body.needsYou.find(
          (d) => d.refId === approvalId,
        ),
      10_000,
      "approval on Desk",
    );
    // The same Message-ID again is a duplicate: no second Approval.
    await deliver({ from: email, to: address, subject: "Weekly report", body: "again", messageId: firstMessageId });
    await new Promise((r) => setTimeout(r, 1500));
    expect(pending().filter((p) => p.toolName === "send_email")).toHaveLength(1);
  });

  it("the chat shows one card for the email, then its Approval, also after a reload", () => {
    const cards = `[...document.querySelectorAll('[data-slot="thread-card"]')]`;
    const inOrder = `(() => {
      const cards = ${cards};
      const email = cards.findIndex((c) => c.textContent.includes("From Alex Doe <${email}>"));
      const approval = cards.findIndex((c) => c.textContent.includes("Draft report") && [...c.querySelectorAll("button")].some((b) => b.textContent.trim() === "Send"));
      return email >= 0 && approval > email;
    })()`;
    for (let load = 0; load < 2; load += 1) {
      a.open("about:blank");
      a.open(`${servers.webUrl}/chat/${COS}`);
      a.waitFor(inOrder, 30_000);
      expect(a.js<number>(`${cards}.filter((c) => c.textContent.includes("Show email")).length`)).toBe(1);
    }
    a.clickButton("Show email");
    a.waitFor(
      `document.querySelector('[role="dialog"] [role="document"]')?.textContent.includes("Please send the weekly report to the team.")`,
      10_000,
    );
    shot("incoming-email");
  });

  it("Edit + Send sends the edited body once, as a reply on the same email thread; a second answer is 409", async () => {
    const edited = { to: email, subject: "Re: Weekly report", body: "Edited report" };
    const res = call(`/api/bots/${COS}/approvals/${approvalId}`, "POST", { approved: true, editedArgs: edited });
    expect(res.status).toBe(200);
    const sent = await until(() => outbox()?.outbox.find((m) => m.text.includes("Edited report")), 45_000, "outbox");
    expect(sent.to).toBe(email);
    expect(sent.headers["In-Reply-To"]).toBe(`<${firstMessageId}>`);
    expect(sent.headers["References"]).toContain(`<${firstMessageId}>`);
    expect(outbox()!.outbox.filter((m) => m.text.includes("Draft report"))).toHaveLength(0);
    // ApprovalStore answers once.
    const again = call(`/api/bots/${COS}/approvals/${approvalId}`, "POST", { approved: true });
    expect(again.status).toBe(409);
    expect(outbox()!.outbox).toHaveLength(1);
  });

  it("daily limit: the send is not delivered, Settings and the send preview show the limit", async () => {
    expect(call("/api/dev/email", "POST", { dailyLimit: true }).status).toBe(200);
    await deliver({
      from: email,
      to: address,
      subject: "Second task",
      body: `/tool send_email ${JSON.stringify({ to: email, subject: "Re: Second task", body: "Limit body" })}`,
      messageId: `task2-${crypto.randomUUID()}@example.test`,
    });
    const second = await until(() => pending().find((p) => p.toolName === "send_email"), 60_000, "second approval");
    expect(call(`/api/bots/${COS}/approvals/${second.id}`, "POST", { approved: true }).status).toBe(200);
    await until(() => call<EmailSettingsJson>("/api/email").body.dailyLimitReached, 45_000, "dailyLimitReached");
    expect(outbox()!.outbox.some((m) => m.text.includes("Limit body"))).toBe(false);
    await deliver({
      from: email,
      to: address,
      subject: "Third task",
      body: `/tool send_email ${JSON.stringify({ to: email, subject: "Re: Third task", body: "Held draft" })}`,
      messageId: `task3-${crypto.randomUUID()}@example.test`,
    });
    const held = await until(
      () => pending().find((p) => p.toolName === "send_email" && p.id !== second.id),
      60000,
      "held draft",
    );
    a.open(`${servers.webUrl}/desk?type=approval`);
    a.waitText("Held draft", 30000);
    a.waitText("Daily email limit reached. Send again tomorrow.");
    a.waitFor(`[...document.querySelectorAll('button:disabled')].some(b=>b.textContent.trim()==="Send")`);
    shot("I9-limit");
    expect(call(`/api/bots/${COS}/approvals/${held.id}`, "POST", { approved: false }).status).toBe(200);
    expect(outbox()!.outbox).toHaveLength(1);
    // Clear the limit for the rest of the suite.
    expect(call("/api/dev/email", "POST", { dailyLimit: false }).status).toBe(200);
    expect(call<EmailSettingsJson>("/api/email").body.dailyLimitReached).toBe(false);
  });
});

describe("M8 Theme", () => {
  it("defaults to System; PATCH /api/me stores Dark and the page paints dark", () => {
    const me = call<{ user: { theme: string } }>("/api/me");
    expect(me.body.user.theme).toBe("system");
    a.open(`${servers.webUrl}/chat/${COS}?settings=account`);
    a.waitText(address, 30_000);
    // System follows the browser's colour scheme.
    const prefersDark = a.js<boolean>(`matchMedia("(prefers-color-scheme: dark)").matches`);
    expect(a.js<boolean>(`document.documentElement.classList.contains("dark")`)).toBe(prefersDark);
    expect(call("/api/me", "PATCH", { theme: "light" }).status).toBe(200);
    a.open(`${servers.webUrl}/chat/${COS}?settings=account`);
    a.waitFor(`!document.documentElement.classList.contains("dark")`, 30_000);
    a.waitText(address, 30_000);
    shot("settings-account-light");

    expect(call("/api/me", "PATCH", { theme: "dark" }).status).toBe(200);
    expect(call<{ user: { theme: string } }>("/api/me").body.user.theme).toBe("dark");
    // A new load (any Surface) reads the stored choice.
    a.open(`${servers.webUrl}/chat/${COS}?settings=account`);
    a.waitFor(`document.documentElement.classList.contains("dark")`, 30_000);
    a.waitText(address, 30_000);
    expect(a.js<string>(`document.documentElement.style.colorScheme`)).toBe("dark");
    shot("settings-account-dark");
    a.open(`${servers.webUrl}/chat/${COS}`);
    a.waitFor(
      `document.documentElement.classList.contains("dark") && !!document.querySelector("[data-state]")`,
      30_000,
    );
    shot("chat-dark");
  });

  it("Light from the Theme pictures in General paints at once and is stored", async () => {
    expect(call<{ user: { theme: string } }>("/api/me").body.user.theme).toBe("dark");
    a.open(`${servers.webUrl}/chat/${COS}?settings=general`);
    a.waitFor(`document.querySelector('[role="radio"][aria-label="Dark"]')?.ariaChecked === "true"`, 30_000);
    shot("settings-general-dark");
    a.js(`document.querySelector('[role="radio"][aria-label="Light"]').click()`);
    a.waitFor(`!document.documentElement.classList.contains("dark")`, 10_000);
    await until(() => call<{ user: { theme: string } }>("/api/me").body.user.theme === "light", 15_000, "theme stored");
    a.open(`${servers.webUrl}/chat/${COS}`);
    a.waitFor(`!!document.querySelector("[data-state]")`, 30_000);
    shot("chat-light");
    // Back to System for the next run.
    expect(call("/api/me", "PATCH", { theme: "system" }).status).toBe(200);
  });
});

describe("Chat settings in General (#71)", () => {
  type Me = { user: { sendWith: string; advancedMode: boolean } };
  const me = () => call<Me>("/api/me").body.user;
  const settingsOf = () => call<{ mode: string; policy: unknown }>(`/api/bots/${COS}/settings`).body;
  const pressControl = (selector: string) =>
    a.waitFor(`(() => { const e = document.querySelector(${JSON.stringify(selector)}); if (!e) return false;
      e.scrollIntoView({ block: "center" }); e.click(); return true; })()`);
  const sent = (text: string) =>
    JSON.stringify(call(`/api/bots/${COS}/messages`).body).includes(JSON.stringify(text).slice(1, -1));

  it("Send with: Enter adds a new line, and the send key sends", async () => {
    a.open(`${servers.webUrl}/chat/${COS}?settings=general`);
    pressControl('[aria-label="Send with"] [role="radio"]:last-of-type');
    await vi.waitFor(() => expect(me().sendWith).toBe("mod-enter"), { timeout: 15_000, interval: 500 });

    a.open(`${servers.webUrl}/chat/${COS}`);
    a.typeInComposer("First line");
    a.press("Enter");
    a.waitFor(`document.querySelectorAll('[contenteditable="true"] p').length === 2`);
    // Not `typeInComposer`: its click moves the cursor.
    a.press("2");
    a.waitFor(`document.querySelectorAll('[contenteditable="true"] p')[1]?.textContent === "2"`);
    expect(sent("First line")).toBe(false);
    a.press(process.platform === "darwin" ? "Meta+Enter" : "Control+Enter");
    await vi.waitFor(() => expect(sent("First line\n\n2")).toBe(true), { timeout: 15_000, interval: 500 });
    expect(call("/api/me", "PATCH", { sendWith: "enter" }).status).toBe(200);
  });

  it("Advanced Mode is one setting of the User and changes no Policy", async () => {
    const { policy } = settingsOf();
    expect(me().advancedMode).toBe(false);
    a.open(`${servers.webUrl}/chat/${COS}?settings=general`);
    pressControl('[role="switch"][aria-label="Advanced Mode"]');
    await vi.waitFor(() => expect(me().advancedMode).toBe(true), { timeout: 15_000, interval: 500 });
    // Older apps read `mode` of the Bot, and what they send changes nothing.
    expect(settingsOf()).toMatchObject({ mode: "advanced", policy });
    expect(call(`/api/bots/${COS}/settings`, "PATCH", { mode: "simple" }).status).toBe(200);
    expect(settingsOf()).toMatchObject({ mode: "advanced", policy });
    expect(me().advancedMode).toBe(true);
    expect(call("/api/me", "PATCH", { advancedMode: false }).status).toBe(200);
  });
});

describe("Email with Resend", () => {
  const domain = "mail.example.com";
  const page = () => a.open(`${servers.webUrl}/chat/${COS}?settings=email`);
  const capture = (name: string) => {
    if (!SHOTS) return;
    for (const width of [1440, 390]) {
      a.resize(width, width === 390 ? 844 : 900);
      for (const theme of ["light", "dark"]) {
        a.js(`document.documentElement.classList.toggle("dark",${theme === "dark"})`);
        a.js("new Promise(resolve=>setTimeout(()=>resolve(true),350))");
        if (name === "records" && width === 390)
          expect(
            a.js(
              "Array.from(document.querySelectorAll('button')).find(b=>b.textContent.trim()==='Check again').getBoundingClientRect().height",
            ),
          ).toBe(44);
        shot(`email-${name}-${width}-${theme}`);
      }
    }
    a.resize(1440, 900);
    a.js('document.documentElement.classList.remove("dark")');
  };

  it("refuses a sending-only key and keeps the operator address", () => {
    if (SHOTS) {
      a.open(`${servers.webUrl}/chat/${COS}`);
      a.waitFor(`!!document.querySelector('[contenteditable=true]')`);
      emailLoading(
        a,
        () =>
          a.js('(history.pushState({},"","?settings=email"),window.dispatchEvent(new PopStateEvent("popstate")),true)'),
        capture,
      );
    } else page();
    a.waitText("Cloudflare Email");
    capture("choose");
    a.clickButton("Connect Resend");
    a.fill("#email-domain", domain);
    a.clickButton("Continue");
    a.waitText("Full access key");
    capture("key");
    a.fill("#resend-key", "re_sending");
    a.clickButton("Continue");
    a.waitText("This key can only send.");
    expect(a.js('document.querySelector("#resend-key").value')).toBe("");
    capture("wrong");
    expect(call<EmailSettingsJson>("/api/email").body.addresses[0]?.address).toBe(address);
  }, 90000);

  it("shows DNS records and checks the domain after Settings closes", async () => {
    a.fill("#resend-key", "re_pending");
    a.clickButton("Continue");
    a.waitText("resend._domainkey.mail");
    a.waitText("Receive");
    a.waitText("receive.example.org");
    a.waitText("existing inbox");
    capture("records");
    expect(call<EmailSettingsJson>("/api/email").body.addresses[0]?.address).toBe(address);
    a.open(`${servers.webUrl}/chat/${COS}`);
    const view = () => call<EmailSettingsJson>("/api/email").body;
    await until(() => view().addresses.some((x) => x.address === COS + "@" + domain), 65000, "background verification");
    expect(JSON.stringify(view())).not.toContain("re_pending");
    page();
    a.waitText(COS + "@" + domain);
    a.waitText("Sends and receives");
    capture("verified");
    const hook = call<{ hook: string }>("/api/dev/email").body.hook;
    const event = JSON.stringify({ type: "email.received", data: { email_id: "example" } });
    const timestamp = String(Math.floor(Date.now() / 1000));
    const signature =
      "v1," +
      createHmac("sha256", "example")
        .update("msg." + timestamp + "." + event)
        .digest("base64");
    const post = (sig: string, token = hook) =>
      fetch(servers.webUrl + "/api/webhooks/resend/" + token, {
        method: "POST",
        headers: { "svix-id": "msg", "svix-timestamp": timestamp, "svix-signature": sig },
        body: event,
      });
    const before = call<{ policy: unknown }>(`/api/bots/${COS}/settings`).body.policy;
    expect((await post("bad")).status).toBe(404);
    expect((await post(signature, crypto.randomUUID())).status).toBe(404);
    expect((await post(signature)).status).toBe(200);
    expect((await post(signature)).status).toBe(200);
    const approval = await until(
      () => pending().find((p) => p.input["body"] === "Friday works."),
      45000,
      "Resend Approval",
    );
    expect(pending().filter((p) => p.input["body"] === "Friday works.")).toHaveLength(1);
    expect(call(`/api/bots/${COS}/settings`).body).toMatchObject({ policy: before });
    expect(view().allowedSenders).toEqual([email]);
    a.open(`${servers.webUrl}/chat/${COS}`);
    a.waitText("Friday works.");
    capture("received");
    expect(call(`/api/bots/${COS}/approvals/${approval.id}`, "POST", { approved: true }).status).toBe(200);
    page();
    a.waitText("Sends and receives");
    a.clickButton("Add a sender");
    a.waitText("This person can give work");
    capture("sender");
    a.fill("#sender", "friend@example.org");
    a.clickButton("Add");
    a.waitText("friend@example.org");
    a.clickButton("Disconnect");
    a.waitText("Disconnect Resend?");
    capture("confirm");
    a.js(
      `([...document.querySelectorAll('[role=alertdialog] button')].find((x) => x.textContent === "Disconnect").click(), true)`,
    );
    a.waitText("Resend is disconnected");
    capture("disconnected");
    expect(view().addresses).toEqual([]);
    expect(view().allowedSenders).toContain("friend@example.org");
    expect(call("/api/email", "POST", { action: "connect", domain, key: "re_failed" }).status).toBe(200);
    page();
    a.waitText("Verification failed.");
    capture("failed");
  }, 150000);
});

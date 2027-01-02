import { describe, expect, it } from "vite-plus/test";
import {
  authenticationVerdict,
  authorizeSender,
  bareAddress,
  botEmailAddress,
  defaultEmailHandle,
  htmlToText,
  normalizeMessageId,
  parseBotAddress,
  replyReferences,
  replySubject,
  secondsUntilUtcMidnight,
  SendEmailInput,
  stripQuotedReply,
  threadParentIds,
  UpdateEmailSettingsInput,
} from "./email";
import { effectiveThemeChoice, resolveTheme, ThemeChoice, UpdateAccountInput, User } from "./user";

describe("M8 email addresses", () => {
  it("keeps distinct Bot slugs on the User domain without the operator handle", () => {
    expect(botEmailAddress("code-bot", null, "mail.example.com")).toBe("code-bot@mail.example.com");
    expect(botEmailAddress("code-bot-2", null, "mail.example.com")).toBe("code-bot-2@mail.example.com");
    expect(botEmailAddress("code-bot-copy123", null, "mail.example.org")).toBe("code-bot-copy123@mail.example.org");
  });

  it("builds and parses <bot>.<handle>@<domain>", () => {
    const address = botEmailAddress("chief-of-staff", "alex", "duckbot.email");
    expect(address).toBe("chief-of-staff.alex@duckbot.email");
    expect(parseBotAddress(address, "duckbot.email")).toEqual({ botSlug: "chief-of-staff", handle: "alex" });
    expect(parseBotAddress('"Chief" <Chief-Of-Staff.Alex+todo@DuckBot.Email>', "duckbot.email")).toEqual({
      botSlug: "chief-of-staff",
      handle: "alex",
    });
  });

  it("refuses other domains and bad local parts", () => {
    expect(parseBotAddress("chief.alex@evil.example", "duckbot.email")).toBeNull();
    expect(parseBotAddress("alex@duckbot.email", "duckbot.email")).toBeNull();
    expect(parseBotAddress(".alex@duckbot.email", "duckbot.email")).toBeNull();
    expect(parseBotAddress("chief.@duckbot.email", "duckbot.email")).toBeNull();
    expect(parseBotAddress("chief.a.b@duckbot.email", "duckbot.email")).toBeNull();
    expect(parseBotAddress("chief.alex@duckbot.email", "")).toBeNull();
  });

  it("derives a default handle from the account email", () => {
    expect(defaultEmailHandle("Alex.Doe@example.com")).toBe("alex-doe");
    expect(defaultEmailHandle("a@example.com")).toBe("user-a");
    expect(UpdateEmailSettingsInput.safeParse({ handle: "has.dot" }).success).toBe(false);
    expect(UpdateEmailSettingsInput.parse({ handle: " Alex-1 " }).handle).toBe("alex-1");
  });

  it("reads bare addresses", () => {
    expect(bareAddress('"Dana" <Dana@Northwind.co>')).toBe("dana@northwind.co");
    expect(bareAddress("not an address")).toBeNull();
    expect(bareAddress(null)).toBeNull();
  });
});

describe("M8 sender authorization", () => {
  const allowed = ["me@example.com", "assistant@example.com"];

  it("accepts an allowed sender with passing authentication", () => {
    expect(
      authorizeSender({
        from: "Me <ME@example.com>",
        allowed,
        authenticationResults: "mx.cloudflare.net; spf=pass smtp.mailfrom=example.com; dkim=pass header.d=example.com",
        requireAuth: true,
      }),
    ).toEqual({ ok: true, sender: "me@example.com" });
  });

  it("refuses senders that are not allowed", () => {
    expect(
      authorizeSender({ from: "x@evil.example", allowed, authenticationResults: "spf=pass", requireAuth: false }),
    ).toEqual({ ok: false, reason: "not-allowed" });
  });

  it("refuses spoofed mail (DMARC fail, or SPF and DKIM fail) even from an allowed address", () => {
    expect(authenticationVerdict("mx; dmarc=fail (p=reject) header.from=example.com", "me@example.com")).toBe("fail");
    expect(authenticationVerdict("mx; spf=fail; dkim=fail", "me@example.com")).toBe("fail");
    expect(
      authorizeSender({ from: "me@example.com", allowed, authenticationResults: "spf=softfail", requireAuth: false }),
    ).toEqual({ ok: false, reason: "auth-failed" });
  });

  it("accepts SPF and DKIM only for the From domain (EG-04)", () => {
    const verdict = (header: string) => authenticationVerdict(`mx.cloudflare.net; ${header}`, "me@example.com");
    // The attacker passes SPF and DKIM for a domain they own.
    expect(verdict("spf=pass smtp.mailfrom=x@evil.example; dkim=pass header.d=evil.example")).toBe("fail");
    expect(verdict("spf=pass smtp.mailfrom=notexample.com")).toBe("fail");
    expect(verdict("spf=pass; dkim=pass")).toBe("none");
    expect(verdict("dmarc=pass header.from=evil.example")).toBe("none");
    expect(verdict("spf=none (dkim=pass header.d=example.com) smtp.helo=x")).toBe("none");
    // Aligned results, also a subdomain and a second DKIM signature.
    expect(verdict("spf=none smtp.helo=x; spf=pass (ok) smtp.mailfrom=bounce@mail.example.com")).toBe("pass");
    expect(verdict("dkim=pass header.d=mailer.example; dkim=pass header.i=@example.com header.s=k1")).toBe("pass");
    expect(verdict("dmarc=pass header.from=Example.com policy.dmarc=none")).toBe("pass");
    expect(verdict("dmarc=fail header.from=example.com; dkim=pass header.d=example.com")).toBe("fail");
    expect(
      authorizeSender({
        from: "me@example.com",
        allowed,
        authenticationResults: "mx.cloudflare.net; spf=pass smtp.mailfrom=evil.example",
        requireAuth: true,
      }),
    ).toEqual({ ok: false, reason: "auth-failed" });
  });

  it("requires a passing result in production, not in dev", () => {
    expect(
      authorizeSender({ from: "me@example.com", allowed, authenticationResults: null, requireAuth: true }),
    ).toEqual({ ok: false, reason: "auth-missing" });
    expect(
      authorizeSender({ from: "me@example.com", allowed, authenticationResults: null, requireAuth: false }).ok,
    ).toBe(true);
    expect(authorizeSender({ from: null, allowed, authenticationResults: null, requireAuth: false })).toEqual({
      ok: false,
      reason: "no-sender",
    });
  });
});

describe("M8 email threading", () => {
  it("normalizes message ids", () => {
    expect(normalizeMessageId(" <ABC@Mail.Example> ")).toBe("abc@mail.example");
    expect(normalizeMessageId("")).toBeNull();
  });

  it("lists parents newest first: In-Reply-To, then References from the end", () => {
    expect(threadParentIds("<c@x>", "<a@x> <b@x> <c@x>")).toEqual(["c@x", "b@x", "a@x"]);
    expect(threadParentIds(null, null)).toEqual([]);
    expect(threadParentIds("c@x", null)).toEqual(["c@x"]);
  });

  it("builds reply References and subjects", () => {
    expect(replyReferences(["a@x", "b@x"], "c@x")).toBe("<a@x> <b@x> <c@x>");
    expect(replyReferences(["a@x", "c@x"], "c@x")).toBe("<a@x> <c@x>");
    expect(replySubject("Quarterly plan")).toBe("Re: Quarterly plan");
    expect(replySubject("RE: Quarterly plan")).toBe("RE: Quarterly plan");
    expect(replySubject("")).toBe("Re: (no subject)");
  });
});

describe("M8 email body", () => {
  it("drops quoted history", () => {
    const text = "Please book the room.\n\nOn Tue, Dec 1, 2026 at 9:00 Bot wrote:\n> Earlier text\n> more";
    expect(stripQuotedReply(text)).toBe("Please book the room.");
    expect(stripQuotedReply("Yes\n> quoted\nThanks")).toBe("Yes\nThanks");
    expect(stripQuotedReply("Hi\n-----Original Message-----\nold")).toBe("Hi");
    expect(stripQuotedReply("Ok\nOn Tue, Dec 1, 2026 at 9:00 AM Chief\n<x@y> wrote:\n> q")).toBe("Ok");
  });

  it("turns HTML into text without markup", () => {
    expect(htmlToText("<p>Hello&nbsp;<b>there</b></p><script>alert(1)</script><div>A &amp; B</div>")).toBe(
      "Hello there\nA & B",
    );
  });

  it("validates send_email input", () => {
    expect(SendEmailInput.safeParse({ to: "x@y.co", subject: "Hi", body: "Text" }).success).toBe(true);
    expect(SendEmailInput.safeParse({ to: "nope", subject: "Hi", body: "Text" }).success).toBe(false);
    expect(SendEmailInput.safeParse({ to: "x@y.co", subject: "", body: "Text" }).success).toBe(false);
  });

  it("expires the daily-limit flag at the next UTC midnight", () => {
    expect(secondsUntilUtcMidnight(new Date("2026-12-12T23:00:00Z"))).toBe(3600);
    expect(secondsUntilUtcMidnight(new Date("2026-12-12T23:59:30Z"))).toBe(60);
  });
});

describe("M8 theme resolution", () => {
  it("System follows the OS", () => {
    expect(resolveTheme("system", true)).toBe("dark");
    expect(resolveTheme("system", false)).toBe("light");
  });

  it("a stored Light or Dark choice wins over the OS", () => {
    expect(resolveTheme("light", true)).toBe("light");
    expect(resolveTheme("dark", false)).toBe("dark");
  });

  it("unknown values fall back to System", () => {
    expect(resolveTheme("purple", true)).toBe("dark");
    expect(resolveTheme(undefined, false)).toBe("light");
  });

  it("the server choice wins over the local cache", () => {
    expect(effectiveThemeChoice("dark", "light")).toBe("dark");
    expect(effectiveThemeChoice(undefined, "light")).toBe("light");
    expect(effectiveThemeChoice(null, "bogus")).toBe("system");
  });

  it("is part of the User and the account update", () => {
    expect(ThemeChoice.options).toEqual(["light", "dark", "system"]);
    expect(UpdateAccountInput.parse({ theme: "dark" })).toEqual({ theme: "dark" });
    expect(UpdateAccountInput.safeParse({ theme: "blue" }).success).toBe(false);
    const user = User.parse({
      id: "u1",
      name: "Alex",
      email: "alex@example.com",
      timezone: "UTC",
      createdAt: "2026-12-12T00:00:00.000Z",
    });
    expect(user.theme).toBe("system");
  });
});

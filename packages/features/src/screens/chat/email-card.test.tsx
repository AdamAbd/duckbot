// @vitest-environment jsdom
import type { IncomingEmail } from "@duckbot/domain";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeAll, expect, it, vi } from "vite-plus/test";
import { BOT, Providers, USER, fakeClient, stubDom } from "../settings/test-utils";
import { IncomingEmailCard } from "./email-card";

beforeAll(stubDom);
afterEach(cleanup);

const HOSTILE =
  '<img src="https://evil.test/p.png"> <script>alert(1)</script> ![x](https://evil.test/a.png) [Pay](https://evil.test)';

function show(values: Partial<IncomingEmail> = {}) {
  const email = {
    name: "Pat",
    from: "pa@example.com",
    to: "bot.alex@duckbot.test",
    subject: "Weekly report",
    text: "Please send it.",
    cut: false,
    ...values,
  };
  const client = fakeClient({ me: async () => ({ user: { ...USER, timezone: "UTC" }, bots: [BOT] }) });
  render(
    <Providers client={client}>
      <IncomingEmailCard email={email} createdAt={Date.UTC(2026, 0, 5, 9, 12)} />
    </Providers>,
  );
}

it("shows the sender, the address, the subject and the text, and opens the full text", async () => {
  show({ cut: true });
  expect(screen.getByText("From Pat <pa@example.com> · To bot.alex@duckbot.test")).toBeTruthy();
  expect(screen.getByText("Weekly report")).toBeTruthy();
  expect(await screen.findByText("Email · Mon 5 Jan · 09:12")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Show email" }));
  expect((await screen.findByRole("document")).textContent).toContain("Please send it.");
  expect(screen.getByText("The preview shows only the first part.")).toBeTruthy();
});

it("keeps a hostile name, subject and body as plain text, on the card and in the full text", async () => {
  show({ name: HOSTILE, subject: HOSTILE, text: HOSTILE });
  fireEvent.click(screen.getByRole("button", { name: "Show email" }));
  await screen.findByRole("dialog");
  expect(document.body.querySelectorAll("img, script, a, iframe")).toHaveLength(0);
  expect(screen.getAllByText(HOSTILE).length).toBeGreaterThanOrEqual(3);
});

it("copies the email as plain text only", async () => {
  const writeText = vi.fn(async (_text: string) => {});
  const write = vi.fn(async () => {});
  vi.stubGlobal("navigator", Object.assign(Object.create(navigator), { clipboard: { writeText, write } }));
  show({ text: HOSTILE });
  fireEvent.keyDown(screen.getByRole("group"), { key: "c" });
  await vi.waitFor(() => expect(writeText).toHaveBeenCalledTimes(1));
  expect(writeText.mock.calls[0]![0]).toBe(
    `From: Pat <pa@example.com>\nTo: bot.alex@duckbot.test\nSubject: Weekly report\n\n${HOSTILE}`,
  );
  expect(write).not.toHaveBeenCalled();
  vi.unstubAllGlobals();
});

it("has no Show email button for an email without text", () => {
  show({ subject: "", text: "" });
  expect(screen.getByText("(no subject)")).toBeTruthy();
  expect(screen.getByText("This email has no text.")).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Show email" })).toBeNull();
});

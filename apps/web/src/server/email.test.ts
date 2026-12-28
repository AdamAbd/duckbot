import { beforeEach, expect, it, vi } from "vite-plus/test";

/** The answer to the sending mail server: a rejection is final, and an error makes it try again (#191). */
const h = vi.hoisted(() => ({ process: async (): Promise<unknown> => ({}) }));

vi.mock("./env", () => ({ env: {} }));
vi.mock("./db", () => ({ db: {}, schema: {} }));
vi.mock("./bots", () => ({}));
vi.mock("@duckbot/harness", () => ({
  emailConfig: () => ({ domain: "duckbot.test", requireAuth: true }),
  EmailStore: class {
    inboundPort() {}
  },
  errorFields: () => ({}),
  logEvent: () => {},
  processInboundEmail: () => h.process(),
  rejectText: () => "Address not accepted",
}));

const { handleInboundEmail } = await import("./email");
const setReject = vi.fn();
const message = { to: "bot.alex@duckbot.test", raw: "", setReject } as unknown as ForwardableEmailMessage;

beforeEach(() => setReject.mockClear());

it("lets the mail server deliver again after a failure", async () => {
  h.process = async () => {
    throw new Error("Failed query with private text");
  };
  await expect(handleInboundEmail(message)).rejects.toThrow(/^Email delivery failed$/);
  expect(setReject).not.toHaveBeenCalled();
});

it("rejects a refused email for good", async () => {
  h.process = async () => ({ status: "rejected", reason: "not-allowed" });
  await handleInboundEmail(message);
  expect(setReject).toHaveBeenCalledWith("Address not accepted");
});

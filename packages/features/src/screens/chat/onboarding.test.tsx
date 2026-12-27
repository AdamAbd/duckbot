// @vitest-environment jsdom
import { ApiError } from "@duckbot/data";
import { MODEL_KEY_BINDINGS, type OnboardingState, type SecretRequest } from "@duckbot/domain";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vite-plus/test";
import { BOT, NOW, Providers, fakeClient, stubDom } from "../settings/test-utils";
import { useOnboardingItems } from "./onboarding";

beforeAll(stubDom);
afterEach(cleanup);

const ACCOUNT = "a".repeat(32);
const FAKE_VALUE = "fake-value-for-tests-only";
const A2: OnboardingState = {
  step: "a2-choose-model",
  model: null,
  secretRequestId: null,
  chips: [],
  connectLink: null,
  connectLinkExpiresAt: null,
};
const a3 = (vendor: "workers-ai" | "openai"): OnboardingState => ({
  ...A2,
  step: "a3-enter-key",
  model: { vendor, model: "model" },
  secretRequestId: "sreq_1",
});
const request = (vendor: "workers-ai" | "openai"): SecretRequest => ({
  id: "sreq_1",
  botId: BOT.id,
  name: "MODEL_KEY",
  kind: "model-key",
  vendor,
  binding: MODEL_KEY_BINDINGS[vendor],
  purpose: "Key",
  status: "pending",
  createdAt: NOW,
  resolvedAt: null,
});

function Thread({ state }: { state: OnboardingState }) {
  return useOnboardingItems(state, "Chief of Staff", { onChip: vi.fn() }).map((item) => (
    <div key={item.id}>{item.node}</div>
  ));
}
const show = (state: OnboardingState, methods: Parameters<typeof fakeClient>[0]) =>
  render(
    <Providers client={fakeClient(methods)}>
      <Thread state={state} />
    </Providers>,
  );
const account = () => screen.findByLabelText<HTMLInputElement>("Account ID");
const token = () => screen.findByLabelText<HTMLInputElement>("API token");
const type = (input: HTMLElement, value: string) => fireEvent.change(input, { target: { value } });
const click = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
/** The error that the field names, not only an error on the page. */
const errorOf = (input: HTMLElement) =>
  document.getElementById(input.getAttribute("aria-describedby") ?? "-")?.textContent;

describe("Workers AI in the first run (#37)", () => {
  it("the Model choice does not ask for an account ID", async () => {
    const applyOnboarding = vi.fn(async () => a3("workers-ai"));
    show(A2, { applyOnboarding });
    fireEvent.click(await screen.findByRole("radio", { name: "Workers AI" }));
    expect(screen.queryByRole("textbox")).toBeNull();
    click("Continue");
    await vi.waitFor(() =>
      expect(applyOnboarding).toHaveBeenCalledWith({
        action: "choose-model",
        vendor: "workers-ai",
        model: expect.any(String),
      }),
    );
  });

  it("one card asks for both values and saves them in one request", async () => {
    const saveSecret = vi.fn(async () => ({}));
    show(a3("workers-ai"), { getSecretRequest: async () => request("workers-ai"), saveSecret });
    expect(await screen.findByText("Connect Workers AI")).toBeTruthy();
    expect(screen.getByText("Used only with api.cloudflare.com")).toBeTruthy();
    type(await account(), ` ${ACCOUNT.toUpperCase()} `);
    type(await token(), `${FAKE_VALUE}\n`);
    click("Save");
    await vi.waitFor(() => expect(saveSecret).toHaveBeenCalledTimes(1));
    expect(saveSecret).toHaveBeenCalledWith(
      expect.objectContaining({ requestId: "sreq_1", accountId: ACCOUNT, value: FAKE_VALUE }),
    );
    expect(document.documentElement.outerHTML).not.toContain(FAKE_VALUE);
  });

  it("shows each error beside its field and keeps the other value", async () => {
    const saveSecret = vi.fn();
    show(a3("workers-ai"), { getSecretRequest: async () => request("workers-ai"), saveSecret });
    await account();
    click("Save");
    expect(errorOf(await account())).toBe("Enter the 32-character account ID.");
    expect(errorOf(await token())).toBe("Paste the API token.");

    type(await account(), "wrong");
    type(await token(), FAKE_VALUE);
    click("Save");
    expect(errorOf(await account())).toBe("Enter the 32-character account ID.");
    expect((await token()).value).toBe(FAKE_VALUE);
    expect((await token()).getAttribute("aria-invalid")).toBeNull();

    type(await account(), ACCOUNT);
    expect((await account()).getAttribute("aria-invalid")).toBeNull();
    type(await token(), "two words");
    click("Save");
    expect(errorOf(await token())).toBe("Check the API token and paste it again.");
    expect((await account()).value).toBe(ACCOUNT);
    expect(saveSecret).not.toHaveBeenCalled();
  });

  it.each([
    ["a network error", new Error("network"), "Couldn't save. Paste the key and try again."],
    ["a server refusal", new ApiError(400, "bad_request", "Invalid request"), "Invalid request"],
  ])("keeps the account ID after %s", async (_name, error, message) => {
    const saveSecret = vi.fn().mockRejectedValue(error);
    show(a3("workers-ai"), { getSecretRequest: async () => request("workers-ai"), saveSecret });
    type(await account(), ACCOUNT);
    type(await token(), FAKE_VALUE);
    click("Save");
    expect((await screen.findByRole("alert")).textContent).toBe(message);
    expect((await account()).value).toBe(ACCOUNT);
    expect((await account()).disabled).toBe(false);

    // The old message goes away with a new token, also when the account ID is now wrong.
    type(await token(), FAKE_VALUE);
    type(await account(), "wrong");
    click("Save");
    expect(errorOf(await account())).toBe("Enter the 32-character account ID.");
    expect((await token()).getAttribute("aria-invalid")).toBeNull();
    expect(screen.queryByText(message)).toBeNull();
  });

  it("another vendor has only the key field", async () => {
    show(a3("openai"), { getSecretRequest: async () => request("openai") });
    expect(await screen.findByPlaceholderText("Paste key")).toBeTruthy();
    expect(screen.queryByLabelText("Account ID")).toBeNull();
  });
});

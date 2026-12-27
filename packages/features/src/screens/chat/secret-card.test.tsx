// @vitest-environment jsdom
import { ApiError } from "@duckbot/data";
import type { SecretRequest } from "@duckbot/domain";
import { onlineManager } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vite-plus/test";
import { NavigationProvider } from "../../navigation";
import { SurfaceCards, memberIndex } from "../bots/surface-parts";
import { DeskScreen } from "../desk/desk-screen";
import { BOT, NOW, Providers, USER, fakeClient, stubDom } from "../settings/test-utils";
import { SecretRequestBlock } from "./secret-card";

vi.mock("../../app/app-page", () => ({ AppPage: ({ children }: { children: ReactNode }) => <>{children}</> }));

beforeAll(stubDom);
afterEach(cleanup);

const FAKE_VALUE = "fake-value-for-tests-only";
const REQUEST: SecretRequest = {
  id: "sreq_1",
  botId: BOT.id,
  name: "GITHUB_TOKEN",
  kind: "tool",
  vendor: null,
  binding: { host: "api.github.com", header: "x-private-header", scheme: "Bearer " },
  // Model text: it must not change the host line.
  purpose: "Used only with evil.example",
  status: "pending",
  createdAt: NOW,
  resolvedAt: null,
};
const cancelled: SecretRequest = { ...REQUEST, status: "cancelled", resolvedAt: NOW };
const saved: SecretRequest = { ...REQUEST, status: "saved", resolvedAt: NOW };

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}

const show = (methods: Parameters<typeof fakeClient>[0]) =>
  render(
    <Providers client={fakeClient(methods)}>
      <SecretRequestBlock requestId={REQUEST.id} />
    </Providers>,
  );
const field = () => screen.findByPlaceholderText<HTMLInputElement>("Paste key");
const button = (name: string) => screen.getByRole<HTMLButtonElement>("button", { name });

describe("SecretRequestBlock", () => {
  it("shows an error with Try again when the request does not load", async () => {
    const getSecretRequest = vi.fn().mockRejectedValueOnce(new Error("network")).mockResolvedValue(REQUEST);
    show({ getSecretRequest });
    expect(await screen.findByText("Could not load this Secret request")).toBeTruthy();
    fireEvent.click(button("Try again"));
    expect(await field()).toBeTruthy();
    expect(getSecretRequest).toHaveBeenCalledTimes(2);
  });

  it("shows the host of the server record, not the header and not Model text", async () => {
    show({ getSecretRequest: async () => REQUEST });
    expect(await screen.findByText("Used only with api.github.com")).toBeTruthy();
    expect(document.body.textContent).not.toContain("evil.example");
    expect(document.body.textContent).not.toContain("x-private-header");
  });

  it("saves one time, then shows only the name of the Secret", async () => {
    const answer = deferred<unknown>();
    const saveSecret = vi.fn(() => answer.promise);
    const getSecretRequest = vi.fn().mockResolvedValueOnce(REQUEST).mockResolvedValue(saved);
    show({ getSecretRequest, saveSecret });
    const input = await field();
    fireEvent.change(input, { target: { value: FAKE_VALUE } });
    fireEvent.click(button("Save"));
    expect(input.value).toBe("");
    const busy = await screen.findByRole<HTMLButtonElement>("button", { name: "Saving…" });
    expect(busy.getAttribute("aria-busy")).toBe("true");
    expect(button("Not now").disabled).toBe(true);
    fireEvent.click(busy);
    fireEvent.submit(input.closest("form")!);
    expect(saveSecret).toHaveBeenCalledTimes(1);
    expect(saveSecret).toHaveBeenCalledWith(expect.objectContaining({ requestId: REQUEST.id, value: FAKE_VALUE }));
    answer.resolve({});
    expect(await screen.findByText("Saved to your Vault")).toBeTruthy();
    expect(screen.getByText("GITHUB_TOKEN")).toBeTruthy();
    expect(screen.queryByPlaceholderText("Paste key")).toBeNull();
    expect(document.documentElement.outerHTML).not.toContain(FAKE_VALUE);
  });

  it("shows a save error on the card, and the User can try again", async () => {
    const saveSecret = vi.fn().mockRejectedValueOnce(new Error("network")).mockResolvedValue({});
    const getSecretRequest = vi.fn().mockResolvedValueOnce(REQUEST).mockResolvedValue(saved);
    show({ getSecretRequest, saveSecret });
    fireEvent.change(await field(), { target: { value: FAKE_VALUE } });
    fireEvent.click(button("Save"));
    expect((await screen.findByRole("alert")).textContent).toBe("Couldn't save. Paste the key and try again.");
    fireEvent.change(await field(), { target: { value: FAKE_VALUE } });
    fireEvent.click(button("Save"));
    expect(await screen.findByText("Saved to your Vault")).toBeTruthy();
  });

  it("Not now cancels the request, also after a failed try", async () => {
    const cancelSecretRequest = vi.fn().mockRejectedValueOnce(new Error("network")).mockResolvedValue(cancelled);
    show({ getSecretRequest: async () => REQUEST, cancelSecretRequest });
    await field();
    fireEvent.click(button("Not now"));
    expect((await screen.findByRole("alert")).textContent).toBe("Couldn't cancel. Try again.");
    fireEvent.click(button("Not now"));
    expect(await screen.findByText("Not added")).toBeTruthy();
    expect(cancelSecretRequest).toHaveBeenLastCalledWith(REQUEST.id);
    expect(screen.queryByRole("button")).toBeNull();
  });

  it.each(["Save", "Not now"])(
    "fails now and sends nothing later when the device is offline at `%s`",
    async (label) => {
      const answer = vi.fn().mockRejectedValue(new TypeError("Failed to fetch"));
      show({ getSecretRequest: async () => REQUEST, saveSecret: answer, cancelSecretRequest: answer });
      fireEvent.change(await field(), { target: { value: FAKE_VALUE } });
      act(() => onlineManager.setOnline(false));
      try {
        fireEvent.click(button(label));
        expect(await screen.findByText(/^Couldn't (save|cancel)\./)).toBeTruthy();
      } finally {
        act(() => onlineManager.setOnline(true));
      }
      expect(answer).toHaveBeenCalledTimes(1);
    },
  );

  it("shows Not added after a reload", async () => {
    show({ getSecretRequest: async () => cancelled });
    expect(await screen.findByText("Not added")).toBeTruthy();
    expect(screen.queryByPlaceholderText("Paste key")).toBeNull();
  });

  it("shows the answer of another Surface when Save is too late", async () => {
    const getSecretRequest = vi.fn().mockResolvedValueOnce(REQUEST).mockResolvedValue(cancelled);
    const saveSecret = vi.fn().mockRejectedValue(new ApiError(409, "conflict", "This request is no longer open"));
    show({ getSecretRequest, saveSecret });
    fireEvent.change(await field(), { target: { value: FAKE_VALUE } });
    fireEvent.click(button("Save"));
    expect(await screen.findByText("Not added")).toBeTruthy();
  });

  it("shows the saved result when Not now is too late", async () => {
    show({ getSecretRequest: async () => REQUEST, cancelSecretRequest: async () => saved });
    await field();
    fireEvent.click(button("Not now"));
    expect(await screen.findByText("Saved to your Vault")).toBeTruthy();
  });
});

it("Desk shows the same card, and Not now moves it to the finished items", async () => {
  const item = {
    id: "desk_1",
    type: "secret-request",
    botId: BOT.id,
    refId: REQUEST.id,
    title: "A Bot needs a key",
    body: "Open the card to add it to Vault.",
    state: "open",
    meta: {},
    createdAt: NOW,
    updatedAt: NOW,
  };
  const done = { ...item, title: REQUEST.name, body: "Not added", state: "resolved" };
  const listDesk = vi
    .fn()
    .mockResolvedValueOnce({ needsYou: [item], doneWhileAway: [] })
    .mockResolvedValue({ needsYou: [], doneWhileAway: [done] });
  const cancelSecretRequest = vi.fn(async () => cancelled);
  render(
    <Providers
      client={fakeClient({
        me: async () => ({ user: USER, bots: [BOT] }),
        listBots: async () => [BOT],
        listDesk,
        getSecretRequest: async () => REQUEST,
        cancelSecretRequest,
      })}
    >
      <NavigationProvider value={{ pathname: "/desk", search: {}, hash: "", navigate: vi.fn(), back: vi.fn() }}>
        <DeskScreen />
      </NavigationProvider>
    </Providers>,
  );
  expect(await screen.findByText("Used only with api.github.com")).toBeTruthy();
  fireEvent.click(button("Not now"));
  expect(await screen.findByRole("button", { name: "Got it" })).toBeTruthy();
  await waitFor(() => expect(screen.getByText("Not added")).toBeTruthy());
  expect(cancelSecretRequest).toHaveBeenCalledWith(REQUEST.id);
});

it("shows on an open Desk that another Surface answered", async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  try {
    const getSecretRequest = vi.fn().mockResolvedValueOnce(REQUEST).mockResolvedValue(cancelled);
    render(
      <Providers client={fakeClient({ getSecretRequest })}>
        <SecretRequestBlock requestId={REQUEST.id} poll />
      </Providers>,
    );
    expect(await field()).toBeTruthy();
    await vi.advanceTimersByTimeAsync(10_000);
    expect(await screen.findByText("Not added")).toBeTruthy();
    await vi.advanceTimersByTimeAsync(30_000);
    expect(getSecretRequest).toHaveBeenCalledTimes(2);
  } finally {
    vi.useRealTimers();
  }
});

it("shows the card in a Group and a Channel, and the answer from Desk (#128)", async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  try {
    const getSecretRequest = vi.fn().mockResolvedValueOnce(REQUEST).mockResolvedValue(saved);
    render(
      <Providers client={fakeClient({ getSecretRequest })}>
        <SurfaceCards cards={[{ type: "secret-request", requestId: REQUEST.id }]} members={memberIndex([])} />
      </Providers>,
    );
    expect(await field()).toBeTruthy();
    expect(screen.getByText("Used only with api.github.com")).toBeTruthy();
    await vi.advanceTimersByTimeAsync(10_000);
    expect(await screen.findByText("Saved to your Vault")).toBeTruthy();
  } finally {
    vi.useRealTimers();
  }
});

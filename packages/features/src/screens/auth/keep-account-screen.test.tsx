// @vitest-environment jsdom
import { ACCOUNT_REMOVED_SOON, ACCOUNT_STOPPED, ApiError } from "@duckbot/data";
import { toast } from "@duckbot/ui";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeAll, expect, it, vi } from "vite-plus/test";
import { FeaturesRoot } from "../../app/config";
import { NavigationProvider, parseSearch, resolveHref, type NavigateTarget } from "../../navigation";
import { featureRoutes, RegistryOutlet } from "../../routes";
import { BOT, Providers, USER, fakeClient, fakeStorage, stubDom } from "../settings/test-utils";

beforeAll(() => {
  stubDom();
  // The chat that opens after `Keep account` connects to its Bot.
  vi.stubGlobal(
    "WebSocket",
    class {
      close() {}
      send() {}
      addEventListener() {}
      removeEventListener() {}
    },
  );
});
afterEach(async () => {
  act(() => void toast.dismiss());
  await act(() => new Promise((done) => setTimeout(done, 300)));
  cleanup();
});

const FINAL = "2099-12-31T12:00:00.000Z";
const TEXT = "Duck Bot deletes it on 31 December. Your Bots are stopped until you decide.";

function open(path: string, finalDate = FINAL) {
  const state = { session: "stopped" as "stopped" | "open" | "none" };
  const methods = {
    me: vi.fn(async () => {
      if (state.session === "none") throw new ApiError(401, "unauthorized", "Signed out");
      if (state.session === "open") return { user: USER, bots: [BOT], hasModelKey: true };
      throw new ApiError(403, "forbidden", "This account will be deleted.", { reason: ACCOUNT_STOPPED, finalDate });
    }),
    keepAccount: vi.fn(async () => {
      state.session = "open";
      return { ok: true };
    }),
    signOut: vi.fn(async () => {
      state.session = "none";
    }),
    getPasswordReset: async () => ({ available: false }),
  };
  /** Calls that no page of a stopped account makes. */
  const others = vi.fn();
  const client = new Proxy(fakeClient(methods as never), {
    get(target, name: string) {
      if (!(name in methods)) others(name);
      return Reflect.get(target, name);
    },
  });
  const at = { href: path };
  function App() {
    const [href, setHref] = useState(path);
    at.href = href;
    const url = new URL(href, "http://test");
    const here = { pathname: url.pathname, search: parseSearch(url.search), hash: url.hash.slice(1) };
    const navigate = (to: string | NavigateTarget) => setHref(resolveHref(here, to));
    return (
      <NavigationProvider value={{ ...here, navigate, back: () => {} }}>
        <FeaturesRoot config={{ storage: fakeStorage() }}>
          <RegistryOutlet />
        </FeaturesRoot>
      </NavigationProvider>
    );
  }
  render(
    <Providers client={client}>
      <App />
    </Providers>,
  );
  return { state, methods, at, others };
}
const button = (name: string) => screen.getByRole<HTMLButtonElement>("button", { name });

it.each([...featureRoutes.map((r) => r.path.replaceAll(/\$\w+/g, "x")), "/not-a-page", "/chat/x?settings=account"])(
  "%s shows only the question, and loads nothing else",
  async (path) => {
    const { methods, at } = open(path);
    await screen.findByRole("heading", { name: "Keep your account?" });
    expect(screen.getByText(TEXT)).toBeTruthy();
    expect(screen.getAllByRole("button").map((b) => b.textContent)).toEqual(["Keep account", "Log out"]);
    await act(() => new Promise((done) => setTimeout(done, 20)));
    expect(at.href).toBe(path);
    // The page does not load the session again and again.
    expect(methods.me).toHaveBeenCalledTimes(1);
  },
);

it("`Keep account` sends one request, and then opens the page of the address", async () => {
  const { methods, state, at } = open("/keep-account");
  let done: () => void = () => {};
  methods.keepAccount.mockImplementation(
    () =>
      new Promise((resolve) => {
        done = () => {
          state.session = "open";
          resolve({ ok: true });
        };
      }),
  );
  const keep = await screen.findByRole("button", { name: "Keep account" });
  act(() => {
    fireEvent.click(keep);
    fireEvent.click(keep);
  });
  fireEvent.click(await screen.findByRole("button", { name: /Opening…/ }));
  fireEvent.click(button("Log out"));
  expect(methods.keepAccount).toHaveBeenCalledTimes(1);
  expect(methods.signOut).not.toHaveBeenCalled();
  await act(async () => done());
  await waitFor(() => expect(screen.queryByText("Keep your account?")).toBeNull());
  await waitFor(() => expect(at.href).toMatch(/^\/chat\//));
});

it("`Log out` goes to the sign-in and does not keep the account", async () => {
  const { methods, at } = open("/desk");
  fireEvent.click(await screen.findByRole("button", { name: "Log out" }));
  await screen.findByLabelText("Email");
  expect(at.href).toMatch(/^\/sign-in/);
  expect(methods.keepAccount).not.toHaveBeenCalled();
});

it("shows a failure in a Toast, and the User can try again", async () => {
  const { methods } = open("/desk");
  methods.keepAccount.mockRejectedValueOnce(
    new ApiError(409, "conflict", "Your account stays, but this needs more time. Try again in a moment."),
  );
  fireEvent.click(await screen.findByRole("button", { name: "Keep account" }));
  expect(await screen.findByText(/this needs more time/)).toBeTruthy();
  await act(() => new Promise((done) => setTimeout(done, 0)));
  fireEvent.click(button("Keep account"));
  await waitFor(() => expect(screen.queryByText("Keep your account?")).toBeNull());
  expect(methods.keepAccount).toHaveBeenCalledTimes(2);
});

it("has no `Keep account` after the final date, also when the page was open before", async () => {
  open("/desk", "2020-12-31T12:00:00.000Z");
  expect((await screen.findByRole<HTMLButtonElement>("button", { name: "Keep account" })).disabled).toBe(true);
  expect(screen.getByText(/The time to keep it ended on 31 December/)).toBeTruthy();
  expect(button("Log out").disabled).toBe(false);
  cleanup();

  const { methods } = open("/desk");
  methods.keepAccount.mockRejectedValueOnce(
    new ApiError(409, "conflict", "The time to keep this account is over.", { reason: ACCOUNT_REMOVED_SOON }),
  );
  fireEvent.click(await screen.findByRole("button", { name: "Keep account" }));
  await screen.findByText(/The time to keep it ended/);
  // Both buttons stay in their places.
  expect(screen.getAllByRole<HTMLButtonElement>("button").map((b) => [b.textContent, b.disabled])).toEqual([
    ["Keep account", true],
    ["Log out", false],
  ]);
});

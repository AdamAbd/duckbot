// @vitest-environment jsdom
import { ApiError } from "@duckbot/data";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeAll, expect, it, vi } from "vite-plus/test";
import { FeaturesRoot } from "../../app/config";
import { NavigationProvider, resolveHref, type NavigateTarget } from "../../navigation";
import { Providers, fakeClient, fakeStorage, stubDom } from "../settings/test-utils";
import { ResetPasswordScreen } from "./reset-password-screen";

beforeAll(stubDom);
afterEach(cleanup);

/** Shows the page while the address is `/reset-password`. */
function open(start: string, methods: Parameters<typeof fakeClient>[0]) {
  const hrefs = [start];
  function App() {
    const [href, setHref] = useState(start);
    const url = new URL(href, "http://test");
    const state = { pathname: url.pathname, search: {}, hash: url.hash.slice(1) };
    const navigate = (to: string | NavigateTarget, options?: { replace?: boolean }) => {
      const next = resolveHref(state, to);
      if (options?.replace) hrefs.pop();
      hrefs.push(next);
      setHref(next);
    };
    return (
      <NavigationProvider value={{ ...state, navigate, back: () => {} }}>
        <FeaturesRoot config={{ storage: fakeStorage() }}>
          {url.pathname === "/reset-password" ? <ResetPasswordScreen /> : <p>Other page</p>}
        </FeaturesRoot>
      </NavigationProvider>
    );
  }
  const me = () => Promise.reject(new ApiError(401, "unauthorized", "Signed out"));
  render(
    <Providers client={fakeClient({ me, ...methods })}>
      <App />
    </Providers>,
  );
  return { hrefs };
}
const field = (name: string) => document.querySelector<HTMLInputElement>(`input[name=${name}]`)!;
const fill = (name: string, value: string) => fireEvent.change(field(name), { target: { value } });
const click = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
const expired = () => Promise.reject(new ApiError(410, "expired_code", "This link has expired."));
/** `Button` ignores a second click in the same task. */
const nextTask = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 0)));

it("sends one request for more clicks, then shows the text that tells nothing about the account", async () => {
  const requestPasswordReset = vi.fn(async (_email: string) => ({ ok: true }));
  const { hrefs } = open("/reset-password", { requestPasswordReset });
  fill("email", "alex");
  click("Send link");
  expect(screen.getByText("Enter a valid email.")).toBeTruthy();
  expect(requestPasswordReset).not.toHaveBeenCalled();
  await nextTask();
  fill("email", " alex@example.com ");
  act(() => {
    for (let i = 0; i < 2; i++)
      document.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
  });
  await screen.findByRole("heading", { name: "Check your email" });
  expect(screen.getByText("If alex@example.com has an account, the link is there. It works for 1 hour.")).toBeTruthy();
  expect(requestPasswordReset).toHaveBeenCalledExactlyOnceWith("alex@example.com");
  click("Send again");
  await waitFor(() => expect(requestPasswordReset).toHaveBeenCalledTimes(2));
  // The email is not in the address.
  expect(hrefs).toEqual(["/reset-password"]);
  await screen.findByRole("button", { name: "Send again" });
  click("Back to sign in");
  expect(hrefs.at(-1)).toBe("/sign-in");
});

it("keeps the email and shows the wait time after too many requests", async () => {
  const text = "Too many tries. Wait 58 minutes.";
  open("/reset-password", { requestPasswordReset: () => Promise.reject(new ApiError(429, "rate_limited", text)) });
  fill("email", "alex@example.com");
  click("Send link");
  expect((await screen.findByRole("alert")).textContent).toBe(text);
  expect(field("email").value).toBe("alex@example.com");
});

it("removes the token from the address, saves the password, and opens the sign-in page", async () => {
  const checkPasswordReset = vi.fn(async (_token: string) => ({ ok: true }));
  const resetPassword = vi.fn(async (_input: object) => ({ ok: true }));
  const { hrefs } = open("/reset-password#token=secret-token", { checkPasswordReset, resetPassword });
  await screen.findByRole("heading", { name: "Choose a new password" });
  expect(hrefs).toEqual(["/reset-password"]);
  expect(checkPasswordReset).toHaveBeenCalledWith("secret-token");
  expect(screen.queryByRole("button", { name: "Back to sign in" })).toBeNull();
  fill("password", "short");
  click("Save password");
  expect(screen.getByText("Use at least 8 characters.")).toBeTruthy();
  await nextTask();
  fill("password", "new-password");
  click("Save password");
  await screen.findByText("Other page");
  expect(resetPassword).toHaveBeenCalledExactlyOnceWith({ token: "secret-token", newPassword: "new-password" });
  expect(hrefs).toEqual(["/sign-in"]);
});

it("shows an old link as expired, and offers a new one", async () => {
  open("/reset-password#token=old", { checkPasswordReset: expired });
  await screen.findByRole("heading", { name: "This link has expired" });
  expect(document.querySelector("input")).toBeNull();
  click("Send a new link");
  expect(screen.getByRole("heading", { name: "Reset your password" })).toBeTruthy();
});

it("shows a link as expired when another tab used it first", async () => {
  open("/reset-password#token=once", { checkPasswordReset: async () => ({ ok: true }), resetPassword: expired });
  await screen.findByRole("heading", { name: "Choose a new password" });
  fill("password", "new-password");
  click("Save password");
  expect(await screen.findByRole("heading", { name: "This link has expired" })).toBeTruthy();
});

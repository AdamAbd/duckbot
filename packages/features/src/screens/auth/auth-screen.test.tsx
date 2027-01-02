// @vitest-environment jsdom
import { ApiError } from "@duckbot/data";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeAll, expect, it, vi } from "vite-plus/test";
import { FeaturesRoot, type FeaturesConfig } from "../../app/config";
import { NavigationProvider } from "../../navigation";
import { Providers, fakeClient, fakeStorage, stubDom } from "../settings/test-utils";
import { SignInScreen, SignUpScreen } from "./auth-screen";

beforeAll(stubDom);
afterEach(cleanup);

function open(
  Screen: () => React.ReactNode,
  methods: Parameters<typeof fakeClient>[0],
  config: Partial<FeaturesConfig> = {},
) {
  const navigate = vi.fn();
  const me = () => Promise.reject(new ApiError(401, "unauthorized", "Signed out"));
  render(
    <Providers client={fakeClient({ me, ...methods })}>
      <NavigationProvider value={{ pathname: "/sign-in", search: {}, hash: "", navigate, back: () => {} }}>
        <FeaturesRoot config={{ storage: fakeStorage(), socialProviders: ["google", "github"], ...config }}>
          <Screen />
        </FeaturesRoot>
      </NavigationProvider>
    </Providers>,
  );
  return { navigate };
}
const input = (name: string) => document.querySelector<HTMLInputElement>(`input[name=${name}]`)!;
const fill = (name: string, value: string) => fireEvent.change(input(name), { target: { value } });
const click = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
const submitTwice = () => {
  // Two events before React can lock the button.
  act(() => {
    for (let i = 0; i < 2; i++)
      document.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
  });
};

it("sends one request for more clicks, and stays locked until the next page", async () => {
  let done!: () => void;
  const signInEmail = vi.fn(() => new Promise((resolve) => (done = () => resolve({}))));
  const signInSocial = vi.fn();
  const { navigate } = open(SignInScreen, { signInEmail, signInSocial });
  fill("email", "alex@example.com");
  fill("password", "password-1");
  submitTwice();
  await screen.findByRole("button", { name: "Signing in…" });
  submitTwice();
  click("Signing in…");
  click("Google");
  expect(signInEmail).toHaveBeenCalledOnce();
  expect(signInSocial).not.toHaveBeenCalled();
  await act(async () => done());
  await waitFor(() => expect(navigate).toHaveBeenCalledExactlyOnceWith("/", { replace: true }));
  submitTwice();
  expect(signInEmail).toHaveBeenCalledOnce();
});

it("keeps the email after a wrong password, and permits a new try", async () => {
  const signInEmail = vi.fn(() => Promise.reject(new ApiError(401, "unauthorized", "Invalid")));
  open(SignInScreen, { signInEmail });
  fill("email", "alex@example.com");
  fill("password", "wrong");
  click("Sign in");
  await screen.findByText("Incorrect email or password. Try again.");
  expect(input("email").value).toBe("alex@example.com");
  fill("password", "password-1");
  click("Sign in");
  await waitFor(() => expect(signInEmail).toHaveBeenCalledTimes(2));
});

it("shows Creating… and puts the error of the server below its field", async () => {
  let fail!: (error: Error) => void;
  const signUpEmail = vi.fn(() => new Promise((_, reject) => (fail = reject)));
  open(SignUpScreen, { signUpEmail });
  fill("name", "Alex Adams");
  fill("email", "alex@example.com");
  fill("password", "password-1");
  submitTwice();
  await screen.findByRole("button", { name: "Creating…" });
  expect(signUpEmail).toHaveBeenCalledOnce();
  await act(async () => fail(new ApiError(422, "conflict", "User already exists")));
  const error = await screen.findByText("That email already has an account.");
  expect(input("email").getAttribute("aria-describedby")).toBe(error.id);
});

it("unlocks the form when Back shows the page again", async () => {
  const signInSocial = vi.fn(async () => ({ url: "https://accounts.example.test" }));
  open(SignInScreen, { signInSocial }, { openInPlace: vi.fn() });
  await act(async () => click("GitHub"));
  const google = () => screen.getByRole<HTMLButtonElement>("button", { name: "Google" });
  expect(google().disabled).toBe(true);
  act(() => void window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true })));
  expect(google().disabled).toBe(false);
});

it("locks the form while a provider opens, and unlocks it after an error", async () => {
  let fail!: (error: Error) => void;
  const signInSocial = vi.fn(() => new Promise((_, reject) => (fail = reject)));
  const signInEmail = vi.fn();
  open(SignInScreen, { signInSocial, signInEmail }, { socialProviders: ["github"] });
  expect(screen.queryByRole("button", { name: "Google" })).toBeNull();
  fill("email", "alex@example.com");
  fill("password", "password-1");
  click("GitHub");
  submitTwice();
  expect(signInEmail).not.toHaveBeenCalled();
  await act(async () => fail(new Error("network")));
  await screen.findByText("Couldn't open GitHub. Try again.");
  expect(screen.getByRole<HTMLButtonElement>("button", { name: "GitHub" }).disabled).toBe(false);
});

it("shows Forgot password? only when the server can send the link", async () => {
  const { navigate } = open(SignInScreen, { getPasswordReset: async () => ({ available: true }) });
  fireEvent.click(await screen.findByRole("button", { name: "Forgot password?" }));
  expect(navigate).toHaveBeenCalledExactlyOnceWith("/reset-password");
  cleanup();
  for (const [Screen, available] of [
    [SignInScreen, false],
    [SignUpScreen, true],
  ] as const) {
    const getPasswordReset = vi.fn(async () => ({ available }));
    open(Screen, { getPasswordReset });
    await waitFor(() => expect(getPasswordReset).toHaveBeenCalled());
    await act(async () => {});
    expect(screen.queryByRole("button", { name: "Forgot password?" })).toBeNull();
    cleanup();
  }
});

it("shows how long to wait after too many tries", async () => {
  const text = "Too many tries. Wait 12 minutes.";
  open(SignInScreen, { signInEmail: () => Promise.reject(new ApiError(429, "bad_request", text)) });
  fill("email", "alex@example.com");
  fill("password", "wrong");
  click("Sign in");
  expect(await screen.findByText(text)).toBeTruthy();
});

it("shows only email and code recovery on an owner server", async () => {
  open(SignInScreen, { getPasswordReset: async () => ({ available: false, owner: true }) });
  await screen.findByText(/npx duckbot code/);
  expect(screen.queryByRole("button", { name: "Google" })).toBeNull();
  expect(screen.queryByRole("button", { name: "Sign up" })).toBeNull();
});

it("keeps the setup code after a refusal and clears the form on success", async () => {
  const { OwnerSetupScreen } = await import("./owner-setup-screen");
  let refused = true;
  const call = vi.fn(async (name: string) => {
    if (name === "ownerStatus") return { registered: false };
    if (refused) throw new ApiError(410, "expired_code", "Expired");
    return { ok: true };
  });
  open(OwnerSetupScreen, { call, signInEmail: async () => ({}) });
  await screen.findByText("Set up your server");
  fill("code", "old-code");
  fill("email", "owner@example.com");
  fill("password", "example-test-password");
  click("Continue");
  await screen.findByText(/This code no longer works/);
  expect(input("code").value).toBe("old-code");
  refused = false;
  fill("code", "new-code");
  click("Continue");
  await screen.findByText("Your server is ready");
  expect(input("code")).toBeNull();
});

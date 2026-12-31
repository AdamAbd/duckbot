// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vite-plus/test";

vi.mock("react-native", () => import("../../test/rn-mock.native"));
vi.mock("uniwind", () => import("../../test/native-mocks").then((m) => m.uniwind));
vi.mock("lucide-react-native", () => import("../../test/native-mocks").then((m) => m.lucide));
vi.mock("react-native-svg", () => import("../../test/native-mocks").then((m) => m.svg));
vi.mock("react-native-safe-area-context", () => import("../../test/native-mocks").then((m) => m.safeArea));

const { BrandPanel, AuthEmailForm, KeepAccountForm, ResetPasswordForm, WelcomeActions } = await import("./auth.native");

afterEach(cleanup);

const nothing = () => {};
const button = (name: string) => screen.getByRole<HTMLButtonElement>("button", { name });
const email = () => screen.getByPlaceholderText<HTMLInputElement>("name@email.com");

it("keeps the form and the email after a wrong password", async () => {
  const onSubmit = vi.fn();
  const form = (props: { status?: "submitting"; error?: string }) => (
    <AuthEmailForm mode="sign-in" onSubmit={onSubmit} onSwitch={nothing} {...props} />
  );
  const { rerender } = render(form({}));
  fireEvent.change(email(), { target: { value: "alex@example.com" } });
  fireEvent.click(button("Sign in"));
  expect(screen.getByLabelText("Password. Enter your password.")).toBe(screen.getByPlaceholderText("••••••••"));
  expect(screen.getByLabelText("Email")).toBe(email());
  expect(onSubmit).not.toHaveBeenCalled();
  // `Button` ignores a second click in the same task.
  await new Promise((resolve) => setTimeout(resolve, 0));
  fireEvent.change(screen.getByPlaceholderText("••••••••"), { target: { value: "wrong" } });
  fireEvent.click(button("Sign in"));
  expect(onSubmit).toHaveBeenCalledOnce();
  rerender(form({ status: "submitting" }));
  expect(button("Sign up").disabled).toBe(true);
  rerender(form({ error: "Incorrect email or password. Try again." }));
  expect(screen.getByText("Incorrect email or password. Try again.")).toBeTruthy();
  expect(email().value).toBe("alex@example.com");
});

it("shows Creating… and locks the Welcome buttons", () => {
  render(
    <>
      <WelcomeActions onGitHub={nothing} onEmail={nothing} locked />
      <AuthEmailForm mode="sign-up" status="submitting" onSubmit={nothing} />
    </>,
  );
  expect(button("Creating…")).toBeTruthy();
  expect(button("Continue with GitHub").disabled).toBe(true);
  expect(button("Continue with email").disabled).toBe(true);
  expect(screen.queryByText("Continue with Google")).toBeNull();
});

it("shows Forgot password? only with a handler", () => {
  const onForgot = vi.fn();
  const { rerender } = render(<AuthEmailForm mode="sign-in" onSubmit={nothing} />);
  expect(screen.queryByText("Forgot password?")).toBeNull();
  rerender(<AuthEmailForm mode="sign-in" onSubmit={nothing} onForgot={onForgot} />);
  fireEvent.click(button("Forgot password?"));
  expect(onForgot).toHaveBeenCalledOnce();
});

it("asks for a reset link, and shows the same text for each email", async () => {
  const onSubmit = vi.fn();
  const { rerender } = render(<ResetPasswordForm view="request" onSubmit={onSubmit} onBack={nothing} />);
  fireEvent.click(button("Send link"));
  expect(screen.getByText("Enter a valid email.")).toBeTruthy();
  await new Promise((resolve) => setTimeout(resolve, 0));
  fireEvent.change(email(), { target: { value: "alex@example.com" } });
  fireEvent.click(button("Send link"));
  expect(onSubmit).toHaveBeenCalledExactlyOnceWith("alex@example.com");
  rerender(<ResetPasswordForm view="sent" email="alex@example.com" onSubmit={onSubmit} onBack={nothing} />);
  expect(screen.getByText("If alex@example.com has an account, the link is there. It works for 1 hour.")).toBeTruthy();
  expect(button("Back to sign in")).toBeTruthy();
});

it("asks to keep the account, and locks both actions during the work", () => {
  const onKeep = vi.fn();
  const onLogOut = vi.fn();
  const form = (props: { pending?: "keep" | "log-out"; ended?: boolean }) => (
    <KeepAccountForm date="31 December" onKeep={onKeep} onLogOut={onLogOut} {...props} />
  );
  const { rerender } = render(form({}));
  expect(screen.getByText("Duck Bot deletes it on 31 December. Your Bots are stopped until you decide.")).toBeTruthy();
  fireEvent.click(button("Keep account"));
  fireEvent.click(button("Log out"));
  expect([onKeep.mock.calls.length, onLogOut.mock.calls.length]).toEqual([1, 1]);
  rerender(form({ pending: "keep" }));
  expect(button("Log out").disabled).toBe(true);
  rerender(form({ ended: true }));
  expect(button("Keep account").disabled).toBe(true);
  expect(button("Log out").disabled).toBe(false);
});

it("keeps white text on the blue panel and a 48 dp password control", () => {
  render(
    <>
      <BrandPanel promise="Duck Bot welcome" />
      <AuthEmailForm mode="sign-in" onSubmit={nothing} />
    </>,
  );
  expect(screen.getByText("Duck Bot welcome").style.color).toBe("rgb(255, 255, 255)");
  expect(button("Show password").classList.contains("size-12")).toBe(true);
  const password = screen.getByPlaceholderText("••••••••");
  expect(password.classList.contains("h-10")).toBe(true);
  expect(password.closest(".min-h-12")).toBeTruthy();
  fireEvent.click(button("Show password"));
  expect(button("Hide password")).toBeTruthy();
});

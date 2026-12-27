// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vite-plus/test";
import { AuthCard, WelcomeActions } from "./auth.web";

afterEach(cleanup);

const nothing = () => {};
const field = (name: string) => document.querySelector<HTMLInputElement>(`input[name=${name}]`)!;
const fill = (name: string, value: string) => fireEvent.change(field(name), { target: { value } });
const button = (name: string) => screen.getByRole<HTMLButtonElement>("button", { name });

it.each([
  ["sign-in", "Signing in…"],
  ["sign-up", "Creating…"],
] as const)("locks each control of %s during the request", (mode, label) => {
  const onSubmit = vi.fn();
  render(
    <AuthCard
      mode={mode}
      status="submitting"
      onGoogle={nothing}
      onGitHub={nothing}
      onSwitch={nothing}
      onSubmit={onSubmit}
    />,
  );
  if (mode === "sign-up") fill("name", "Alex Adams");
  fill("email", "alex@example.com");
  fill("password", "password-1");
  fireEvent.click(button(label));
  fireEvent.submit(document.querySelector("form")!);
  expect(onSubmit).not.toHaveBeenCalled();
  expect(button("Google").disabled).toBe(true);
  expect(button("GitHub").disabled).toBe(true);
  expect(button(mode === "sign-in" ? "Sign up" : "Sign in").disabled).toBe(true);
});

it("shows each error below its field and sends nothing", async () => {
  const onSubmit = vi.fn();
  render(<AuthCard mode="sign-up" onSubmit={onSubmit} />);
  fill("email", "alex");
  fill("password", "short");
  fireEvent.click(button("Create account"));
  const error = (name: string) => document.getElementById(field(name).getAttribute("aria-describedby")!)!.textContent;
  expect(error("name")).toBe("Enter your name.");
  expect(error("email")).toBe("Enter a valid email.");
  expect(error("password")).toBe("Use at least 8 characters.");
  expect(document.activeElement).toBe(field("name"));
  expect(onSubmit).not.toHaveBeenCalled();
  // `Button` ignores a second click in the same task.
  await new Promise((resolve) => setTimeout(resolve, 0));
  fill("name", "Alex Adams");
  fill("email", "alex@example.com");
  fill("password", "password-1");
  fireEvent.click(button("Create account"));
  expect(onSubmit).toHaveBeenCalledExactlyOnceWith({
    name: "Alex Adams",
    email: "alex@example.com",
    password: "password-1",
  });
  expect(screen.queryByRole("alert")).toBeNull();
});

it("shows only the providers of the server, and locks them", () => {
  const { rerender } = render(<WelcomeActions onGitHub={nothing} onEmail={nothing} />);
  expect(screen.queryByRole("button", { name: "Continue with Google" })).toBeNull();
  expect(button("Continue with GitHub").disabled).toBe(false);
  rerender(<WelcomeActions onGitHub={nothing} onEmail={nothing} locked />);
  expect(button("Continue with GitHub").disabled).toBe(true);
  expect(button("Continue with email").disabled).toBe(true);
});

// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vite-plus/test";

vi.mock("react-native", () => import("../../test/rn-mock.native"));
vi.mock("uniwind", () => import("../../test/native-mocks").then((m) => m.uniwind));
vi.mock("lucide-react-native", () => import("../../test/native-mocks").then((m) => m.lucide));
vi.mock("react-native-svg", () => import("../../test/native-mocks").then((m) => m.svg));
vi.mock("react-native-safe-area-context", () => import("../../test/native-mocks").then((m) => m.safeArea));

const { EmailCard } = await import("./email.native");
afterEach(cleanup);

it("shows an incoming email as plain text, and Show email only when it can open", () => {
  const onShowEmail = vi.fn();
  const preview = "<b>Hi</b> [Pay](https://evil.test)";
  const card = (show?: () => void) => (
    <EmailCard meta="Email · 09:12" subject="Report" route="From pa@example.com" preview={preview} onShowEmail={show} />
  );
  const { rerender } = render(card(onShowEmail));
  expect(screen.getByText(preview)).toBeTruthy();
  fireEvent.click(screen.getByText("Show email"));
  expect(onShowEmail).toHaveBeenCalledTimes(1);
  rerender(card());
  expect(screen.queryByText("Show email")).toBeNull();
});

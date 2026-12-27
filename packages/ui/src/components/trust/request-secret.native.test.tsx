// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vite-plus/test";

vi.mock("react-native", () => import("../../test/rn-mock.native"));
vi.mock("uniwind", () => import("../../test/native-mocks").then((m) => m.uniwind));
vi.mock("lucide-react-native", () => import("../../test/native-mocks").then((m) => m.lucide));
vi.mock("react-native-svg", () => import("../../test/native-mocks").then((m) => m.svg));
vi.mock("react-native-safe-area-context", () => import("../../test/native-mocks").then((m) => m.safeArea));

const { RequestSecretCard } = await import("./request-secret.native");
afterEach(cleanup);

it("shows the host and Not now, and stops both buttons while it cancels", () => {
  const onCancel = vi.fn();
  const card = (status: "idle" | "cancelling") => (
    <RequestSecretCard title="Add GITHUB_TOKEN" host="api.github.com" status={status} onCancel={onCancel} />
  );
  const { rerender } = render(card("idle"));
  expect(document.body.textContent).toContain("Used only with api.github.com");
  fireEvent.click(screen.getByText("Not now"));
  expect(onCancel).toHaveBeenCalledTimes(1);
  rerender(card("cancelling"));
  fireEvent.click(screen.getByText("Not now"));
  expect(onCancel).toHaveBeenCalledTimes(1);
});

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

it("shows a second field, its error, and keeps both values when one is wrong", async () => {
  const onSave = vi.fn();
  render(
    <RequestSecretCard
      title="Connect Workers AI"
      placeholder="API token"
      extraField={{ label: "Account ID" }}
      check={(value, extra) => ({
        ...(value ? {} : { value: "Paste the API token." }),
        ...(extra === "good" ? {} : { extra: "Wrong account ID." }),
      })}
      onSave={onSave}
    />,
  );
  const field = (name: string) => screen.getByPlaceholderText<HTMLInputElement>(name);
  fireEvent.change(field("API token"), { target: { value: "fake-value-for-tests-only" } });
  fireEvent.click(screen.getByText("Save"));
  expect(document.body.textContent).toContain("Wrong account ID.");
  expect(field("Account ID").getAttribute("aria-label")).toBe("Account ID. Wrong account ID.");
  expect(document.body.textContent).not.toContain("Paste the API token.");
  expect(field("API token").value).toBe("fake-value-for-tests-only");
  expect(onSave).not.toHaveBeenCalled();
  fireEvent.change(field("Account ID"), { target: { value: "good" } });
  expect(document.body.textContent).not.toContain("Wrong account ID.");
  // The button ignores a second click in the same tick.
  await new Promise((done) => setTimeout(done, 0));
  fireEvent.click(screen.getByText("Save"));
  expect(onSave).toHaveBeenCalledWith("fake-value-for-tests-only", "good");
  expect(field("API token").value).toBe("");
  expect(field("Account ID").value).toBe("good");
});

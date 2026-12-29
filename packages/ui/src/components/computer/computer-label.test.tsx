// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";

vi.mock("react-native", () => import("../../test/rn-mock.native"));
vi.mock("uniwind", () => import("../../test/native-mocks").then((m) => m.uniwind));
vi.mock("lucide-react-native", () => import("../../test/native-mocks").then((m) => m.lucide));
vi.mock("react-native-safe-area-context", () => import("../../test/native-mocks").then((m) => m.safeArea));

const web = await import("./computer-label.web");
const native = await import("./computer-label.native");
afterEach(cleanup);

describe.each([
  ["web", web.ComputerLabel],
  ["native", native.ComputerLabel],
])("ComputerLabel on %s", (_name, ComputerLabel) => {
  it("always shows the name beside the color, as text", () => {
    const name = `<img src=x onerror="alert(1)"> ${"long".repeat(40)}`;
    const { container } = render(<ComputerLabel name={name} color="cyan" state="Offline" />);
    expect(screen.getByText(name)).toBeTruthy();
    expect(screen.getByText("· Offline")).toBeTruthy();
    expect(container.querySelector("img")).toBeNull();
    expect(container.innerHTML).toContain("bg-cyan-600");
  });

  it("shows only the name when the server gives no color", () => {
    const { container } = render(<ComputerLabel name="Mac" />);
    expect(container.textContent).toBe("Mac");
    expect(container.innerHTML).not.toContain("rounded-full");
  });
});

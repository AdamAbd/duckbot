// @vitest-environment jsdom
import { COMPUTER_COLOR } from "./computer-label.types";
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
    expect(container.innerHTML).toContain("bg-[#218fbf]");
  });

  it("shows only the name when the server gives no color", () => {
    const { container } = render(<ComputerLabel name="Mac" />);
    expect(container.textContent).toBe("Mac");
    expect(container.innerHTML).not.toContain("rounded-full");
  });
});

it("keeps the white selection mark above 3:1 on all eight F27 swatches", () => {
  const swatches = Object.values(COMPUTER_COLOR);
  expect(swatches).toEqual([
    "bg-[#7d5cd6]",
    "bg-[#218fbf]",
    "bg-[#cc7321]",
    "bg-[#33945c]",
    "bg-[#cc4d8f]",
    "bg-[#b38c0d]",
    "bg-[#3d6be0]",
    "bg-[#6b7078]",
  ]);
  for (const swatch of swatches) {
    const channel = (offset: number) => {
      const value = Number.parseInt(swatch.slice(offset, offset + 2), 16) / 255;
      return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
    };
    const luminance = 0.2126 * channel(5) + 0.7152 * channel(7) + 0.0722 * channel(9);
    expect(1.05 / (luminance + 0.05), swatch).toBeGreaterThanOrEqual(3);
  }
});

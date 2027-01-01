// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vite-plus/test";

vi.mock("react-native", () => import("../../test/rn-mock.native"));
vi.mock("uniwind", () => import("../../test/native-mocks").then((m) => m.uniwind));
vi.mock("react-native-safe-area-context", () => import("../../test/native-mocks").then((m) => m.safeArea));
vi.mock("@rn-primitives/switch", async () => {
  const { View } = await import("../../test/rn-mock.native");
  return { Root: View, Thumb: View };
});
const { Switch } = await import("./switch.native");
afterEach(cleanup);

it.each([true, false])("keeps the 40 by 24 track and 20 dp thumb with checked=%s", (checked) => {
  render(<Switch aria-label="Advanced Mode" checked={checked} />);
  const track = screen.getByLabelText("Advanced Mode");
  expect(track.className).toContain("h-6 w-10");
  expect(track.firstElementChild?.className).toContain("size-5");
});

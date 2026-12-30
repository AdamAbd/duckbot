// @vitest-environment jsdom
import { act, render } from "@testing-library/react";
import { expect, it, vi } from "vite-plus/test";

const motion = vi.hoisted(() => ({ set: (_reduce: boolean) => {}, stop: vi.fn(), remove: vi.fn(), start: vi.fn() }));
vi.mock("react-native", async () => {
  const mock = await import("../../test/rn-mock.native");
  return {
    ...mock,
    AccessibilityInfo: {
      isReduceMotionEnabled: async () => false,
      addEventListener: (_event: string, set: (reduce: boolean) => void) => {
        motion.set = set;
        return { remove: motion.remove };
      },
    },
    Animated: { ...mock.Animated, loop: () => motion },
  };
});
vi.mock("uniwind", () => import("../../test/native-mocks").then((m) => m.uniwind));
vi.mock("react-native-svg", () => import("../../test/native-mocks").then((m) => m.svg));
vi.mock("lucide-react-native", () => import("../../test/native-mocks").then((m) => m.lucide));
vi.mock("react-native-safe-area-context", () => import("../../test/native-mocks").then((m) => m.safeArea));
const { DuckAvatar } = await import("./duck-avatar.native");

it("stops an active animation when the User turns on reduced motion", async () => {
  const view = render(<DuckAvatar character="chief-of-staff" state="working" />);
  await act(async () => {
    await Promise.resolve();
  });
  expect(motion.start).toHaveBeenCalledOnce();
  act(() => motion.set(true));
  expect(motion.stop).toHaveBeenCalledOnce();
  view.unmount();
  expect(motion.remove).toHaveBeenCalledOnce();
});

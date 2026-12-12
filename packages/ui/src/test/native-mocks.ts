/**
 * Shared `vi.mock` factories for native render tests. Each test file calls:
 *   vi.mock("react-native", () => import("../../test/rn-mock.native"));
 *   vi.mock("uniwind", () => import("../../test/native-mocks").then((m) => m.uniwind));
 * …and the same for lucide, svg, safe-area and expo-clipboard.
 */
import * as React from "react";

export const uniwind = {
  withUniwind: <T>(Component: T) => Component,
  Uniwind: { setTheme: () => {} },
  useUniwind: () => ({ theme: "light", hasAdaptiveThemes: false }),
};

function Icon({ className }: { className?: string }) {
  return React.createElement("svg", { "data-icon": "", className });
}

/** Every `lucide-react-native` export is the same stub icon; `LucideProvider` passes children through. */
export const lucide = new Proxy(
  { __esModule: true, LucideProvider: ({ children }: { children?: React.ReactNode }) => children },
  {
    get: (target, key) => (key in target ? target[key as keyof typeof target] : key === "then" ? undefined : Icon),
    has: () => true,
  },
);

export const svg = {
  __esModule: true,
  default: ({ children }: { children?: React.ReactNode }) => React.createElement("svg", null, children),
  SvgXml: () => React.createElement("svg", { "data-svg": "xml" }),
  Circle: () => null,
  G: ({ children }: { children?: React.ReactNode }) => children,
};

export const safeArea = {
  SafeAreaView: ({ children, className }: { children?: React.ReactNode; className?: string }) =>
    React.createElement("div", { className }, children),
  SafeAreaProvider: ({ children }: { children?: React.ReactNode }) => children,
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
};

export const clipboard = { setStringAsync: async () => true };
